"""Safety controls for the management CLI. No execution or real quota providers."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import time
from uuid import uuid4

import wp01

ROOT=Path(__file__).absolute().parents[1]
COMMANDS={"approval-grant","approval-deny","approval-revoke","approvals","admission",
          "quota-check","workspace-create","workspaces","workspace-review","workspace-clean"}
RISKS={"inspect":"L1","test":"L2","formal-change":"L3"}
RESERVE=60
BUFFER=2
POLL=30
STALE=90


def apply_sql(db, filename):
    for statement in (ROOT/"src"/filename).read_text(encoding="utf-8").split(";"):
        sql=statement.strip()
        if sql and sql not in ("BEGIN IMMEDIATE","COMMIT"):
            db.execute(sql)


def initialize(db, migrate=False):
    """Existing V1 data may only be upgraded by a separately authorized caller."""
    with wp01.transaction(db):
        version=db.execute("PRAGMA user_version").fetchone()[0]
        if version==0:
            apply_sql(db,"schema.sql")
            version=1
            migrate=True
        if version==1 and migrate:
            apply_sql(db,"schema_v2.sql")
        elif version not in (1,2,3,4):
            raise ValueError("unsupported schema version")


def scope_record(db, task_id):
    return db.execute(
        "SELECT t.task_id,t.status,t.operation,t.payload_sha256,p.project_id,p.path,p.allowed_scope, "
        "(SELECT COALESCE(MAX(event_id),0) FROM events WHERE project_id=p.project_id AND kind='project_scope_changed') AS scope_revision "
        "FROM tasks t JOIN projects p ON t.project_id=p.project_id WHERE t.task_id=?",(task_id,)
    ).fetchone()


def fingerprint(row):
    fields=[row[key] for key in ("project_id","path","allowed_scope","operation","payload_sha256","scope_revision")]
    return hashlib.sha256(json.dumps(fields,ensure_ascii=True).encode("ascii")).hexdigest()


def risk(operation):
    return RISKS.get(operation,"L4")


def latest(db, task_id):
    return db.execute("SELECT * FROM approvals WHERE task_id=? ORDER BY rowid DESC LIMIT 1",
                      (task_id,)).fetchone()


def approval(db, task_id, action, now, duration=None):
    if action not in {"grant","deny","revoke"} or type(now) is not int:
        raise ValueError("invalid approval operation")
    with wp01.transaction(db):
        row=scope_record(db,task_id)
        if row is None:
            wp01.record(db,"approval_refused",reason="unknown_task")
            return {"allowed":False,"reason":"unknown_task"}
        level=risk(row["operation"])
        previous=latest(db,task_id)
        reason=None
        expires=None
        if action=="grant":
            if row["status"]!="imported":
                reason="task_rejected"
            elif level not in {"L1","L2"}:
                reason="human_review" if level=="L3" else "operation_prohibited"
            elif row["operation"] not in json.loads(row["allowed_scope"]):
                reason="outside_project_scope"
            elif previous and previous["decision"]=="deny":
                reason="approval_denied"
            elif type(duration) is not int or duration<=0 or duration>2147483647:
                reason="invalid_expiry"
            else:
                expires=now+duration
        if action=="revoke" and (not previous or previous["decision"]!="grant"):
            reason="no_grant_to_revoke"
        if reason:
            wp01.record(db,"approval_refused",row["project_id"],task_id,reason=reason,risk=level)
            return {"allowed":False,"reason":reason}
        ident=uuid4().hex
        db.execute("INSERT INTO approvals VALUES(?,?,?,?,'local_cli',?,?,?)",
                   (ident,task_id,action,fingerprint(row),level,now,expires))
        wp01.record(db,"approval_changed",row["project_id"],task_id,
                    approval_id=ident,decision=action,risk=level,expires_at=expires)
        return {"recorded":True,"decision":action,"approval_id":ident}


def gate(db, task_id, now):
    row=scope_record(db,task_id)
    if not row:
        return "unknown_task"
    if row["status"]!="imported":
        return "task_rejected"
    level=risk(row["operation"])
    if level not in {"L1","L2"}:
        return "human_review" if level=="L3" else "operation_prohibited"
    if row["operation"] not in json.loads(row["allowed_scope"]):
        return "outside_project_scope"
    current=latest(db,task_id)
    if not current or current["decision"]!="grant":
        return "approval_missing_or_inactive"
    if not current["issued_at"]<=now<current["expires_at"]:
        return "approval_expired_or_clock_invalid"
    if current["scope_sha256"]!=fingerprint(row):
        return "approval_scope_changed"
    return None


class MockQuota:
    """Explicit applicable-window identities; sparse updates retain other timestamps."""
    kind="mock"

    def __init__(self, applicable, account, fee_mode, extra_cost):
        if (not isinstance(applicable,(tuple,list)) or not applicable or
                not all(isinstance(key,str) and wp01.IDENTIFIER.fullmatch(key) for key in applicable)
                or len(set(applicable))!=len(applicable)):
            raise ValueError("invalid applicable windows")
        self.applicable=tuple(applicable)
        self.account=account
        self.fee_mode=fee_mode
        self.extra_cost=extra_cost
        self.windows={}

    def update(self, updates):
        if not isinstance(updates,dict) or not set(updates)<=set(self.applicable):
            raise ValueError("unexpected quota windows")
        for key, sample in updates.items():
            if not isinstance(sample,dict) or set(sample)!={"used","observed_at","reset_at"}:
                self.windows[key]=None
                continue
            prior=self.windows.get(key)
            if prior and type(sample["observed_at"]) is int and type(prior["observed_at"]) is int:
                if sample["observed_at"]<prior["observed_at"]:
                    self.windows[key]=None
                    continue
            self.windows[key]=dict(sample)


def assess(provider, now, reserve=RESERVE, mode="mock"):
    if mode!="mock" or not isinstance(provider,MockQuota):
        return {"allowed":False,"reason":"real_provider_not_verified","windows":{}}
    if type(now) is not int or type(reserve) is not int or not 40<=reserve<=80:
        raise ValueError("invalid quota policy input")
    evidence={"allowed":False,"reason":None,"reserve":reserve,"buffer":BUFFER,"windows":{}}
    if (provider.account!="mock_included" or provider.fee_mode!="included" or
            type(provider.extra_cost) is not int or provider.extra_cost!=0):
        evidence["reason"]="fee_or_account_not_approved"
        return evidence
    for key in provider.applicable:
        sample=provider.windows.get(key)
        if not sample:
            evidence["reason"]="quota_unknown"
            return evidence
        used,observed,reset=(sample[k] for k in ("used","observed_at","reset_at"))
        if (type(used) not in (int,float) or not 0<=used<=100 or not math.isfinite(used)
                or type(observed) is not int or type(reset) is not int or observed>now or reset<=observed):
            evidence["reason"]="quota_invalid"
            return evidence
        if now-observed>STALE or reset<=now:
            evidence["reason"]="quota_stale"
            return evidence
        evidence["windows"][key]={"margin":max(0,100-used-reserve-BUFFER),"observed_at":observed,"reset_at":reset}
    evidence["allowed"]=all(window["margin"]>0 for window in evidence["windows"].values())
    evidence["reason"]="mock_policy_pass" if evidence["allowed"] else "quota_reserve"
    return evidence


def evaluate(db, task_id, provider, now, phase, mode="mock", reserve=RESERVE):
    if phase not in {"before","during"}:
        raise ValueError("invalid quota phase")
    result=assess(provider,now,reserve,mode)
    with wp01.transaction(db):
        row=scope_record(db,task_id)
        if not row:
            raise ValueError("unknown task")
        token=uuid4().hex
        data=json.dumps(result,sort_keys=True)
        db.execute("INSERT INTO quota_snapshots VALUES(?,?,?,?,?,?,?)",
                   (token,task_id,mode,phase,now,result["allowed"],data))
        wp01.record(db,"quota_assessed",row["project_id"],task_id,
                    snapshot_id=token,phase=phase,allowed=result["allowed"],reason=result["reason"])
    return {"snapshot_id":token,**result}


def admission_reason(db, task_id, now):
    reason=gate(db,task_id,now)
    if reason:
        return reason
    latest_quota=db.execute("SELECT provider,allowed,evaluated_at,phase FROM quota_snapshots "
                             "WHERE task_id=? ORDER BY rowid DESC LIMIT 1",(task_id,)).fetchone()
    if (not latest_quota or latest_quota["provider"]!="mock" or not latest_quota["allowed"]
            or not 0<=now-latest_quota["evaluated_at"]<=STALE):
        return "mock_quota_missing_denied_or_stale"
    if not db.execute("SELECT 1 FROM quota_snapshots WHERE task_id=? AND provider='mock' AND phase='before' AND allowed=1", (task_id,)).fetchone():
        return "mock_quota_before_missing"
    checked=json.loads(db.execute("SELECT evidence FROM quota_snapshots WHERE task_id=? "
                                 "ORDER BY rowid DESC LIMIT 1",(task_id,)).fetchone()[0])
    if any(now-window["observed_at"]>STALE or now>=window["reset_at"]
           for window in checked["windows"].values()):
        return "mock_quota_missing_denied_or_stale"
    return None


def provider_input(raw):
    if not isinstance(raw,dict) or set(raw)!={"applicable","account","fee_mode","extra_cost","windows"}:
        raise ValueError("invalid quota input")
    result=MockQuota(raw["applicable"],raw["account"],raw["fee_mode"],raw["extra_cost"])
    result.update(raw["windows"])
    return result


def main(argv):
    from workspace_guard import create, clean, protect
    parser=wp01.PrivateParser(description="WP02 safety controls for fictional projects")
    commands=parser.add_subparsers(dest="command",required=True)
    for name in ("approval-grant","approval-deny","approval-revoke","approvals","admission",
                 "quota-check","workspace-create"):
        item=commands.add_parser(name)
        item.add_argument("task_id")
        if name=="approval-grant":
            item.add_argument("--seconds",type=int,required=True)
        elif name=="quota-check":
            item.add_argument("--phase",choices=("before","during"),default="before")
            item.add_argument("--reserve",type=int,default=RESERVE)
        elif name=="workspace-create":
            item.add_argument("--kind",choices=("copy","git"),required=True)
            item.add_argument("--file",action="append",default=[])
            item.add_argument("--sqlite",action="append",default=[])
            item.add_argument("--git")
    commands.add_parser("workspaces")
    for name in ("workspace-review","workspace-clean"):
        item=commands.add_parser(name)
        item.add_argument("workspace_id")
        if name=="workspace-clean":
            item.add_argument("--git")
    options=parser.parse_args(argv)
    now=int(time.time())
    try:
        with wp01.store() as db:
            if db.execute("PRAGMA user_version").fetchone()[0] not in (2,3,4):
                wp01.print_json({"status":"BLOCKED","reason":"separately authorized V1 migration required"})
                return 2
            cmd=options.command
            if cmd.startswith("approval-"):
                out=approval(db,options.task_id,cmd.split("-")[1],now,getattr(options,"seconds",None))
            elif cmd=="approvals":
                out=[dict(row) for row in db.execute(
                    "SELECT approval_id,decision,risk,issued_at,expires_at FROM approvals WHERE task_id=? ORDER BY rowid",
                    (options.task_id,))]
            elif cmd=="admission":
                with wp01.transaction(db):
                    reason=admission_reason(db,options.task_id,now)
                    if scope_record(db,options.task_id):
                        wp01.record(db,"mock_admission_checked",task_id=options.task_id,reason=reason)
                out={"allowed":reason is None,"reason":reason,"scope":"fictional_workspace_only"}
            elif cmd=="quota-check":
                provider=provider_input(wp01.parse_task_input())
                out=evaluate(db,options.task_id,provider,now,options.phase,reserve=options.reserve)
            elif cmd=="workspace-create":
                out=create(db,options.task_id,now,options.kind,options.file,options.sqlite,options.git)
            elif cmd=="workspace-review":
                out=protect(db,options.workspace_id)
            elif cmd=="workspace-clean":
                out=clean(db,options.workspace_id,options.git)
            else:
                out=[dict(row) for row in db.execute("SELECT workspace_id,task_id,kind,status,created_at FROM workspaces")]
            wp01.print_json(out)
            return 2 if isinstance(out,dict) and out.get("allowed") is False else 0
    except (ValueError,OSError,wp01.sqlite3.Error):
        wp01.print_json({"status":"BLOCKED","reason":"invalid input or unsafe safety-control state"})
        return 2
