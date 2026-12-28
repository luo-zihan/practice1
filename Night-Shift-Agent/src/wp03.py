"""F04/F08/F10 for supervised fictional fixtures. No generic execution adapter."""
from contextlib import closing, contextmanager, nullcontext
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import threading
import time
from uuid import uuid4

sys.path.insert(0,str(Path(__file__).absolute().parent))
import wp01
import wp02
import workspace_guard as workspace
from execution_job import Job, exit_code, settled_active, wait_exit, until
import stop_journal
import power_guard
import qa_runner

COMMANDS={"fixture-init","mock-power","plan","plan-status","request","run","supervise",
          "run-status","cancel","recover","checkpoint","reconcile"}
FAMILY=re.compile(r"wp03-[a-z0-9-]{1,48}\Z")
MOCK_OPERATIONS={"inspect","test"}
PHASES={1,2,3}


def migrate(db):
    """Only an explicitly supplied isolated connection is migrated."""
    wp02.initialize(db,migrate=True)
    with wp01.transaction(db):
        version=db.execute("PRAGMA user_version").fetchone()[0]
        if version==2:
            wp02.apply_sql(db,"schema_v3.sql")
        elif version not in (3,4):
            raise ValueError("unsupported schema")


def approved_runtime(path):
    runtime=wp01.checked(Path(path))
    if runtime.parent!=wp01.ROOT/"runtime" or not FAMILY.fullmatch(runtime.name):
        raise ValueError("dedicated fictional WP03 runtime required")
    marker=wp01.checked(runtime/".fictional")
    if marker.stat().st_nlink!=1 or marker.read_bytes()!=b"WP03 fictional runtime\n":
        raise ValueError("missing fixture marker")
    return runtime


def initialize_runtime(runtime):
    if runtime.parent!=wp01.ROOT/"runtime" or not FAMILY.fullmatch(runtime.name):
        raise ValueError("invalid isolated fixture path")
    wp01.checked(runtime,missing=True)
    runtime.mkdir()
    (runtime/"projects").mkdir()
    (runtime/".fictional").write_bytes(b"WP03 fictional runtime\n")
    wp01.RUNTIME=runtime
    with wp01.store() as db:
        migrate(db)


def row(db,run_id):
    result=db.execute("SELECT * FROM execution_runs WHERE run_id=?",(run_id,)).fetchone()
    if result is None:
        raise ValueError("unknown run")
    return result


def short_rows(db):
    return [dict(r) for r in db.execute("SELECT * FROM execution_runs ORDER BY rowid")]


def make_plan(db, items, now, total_budget):
    if not isinstance(items,list) or not items or len(items)>32 or type(total_budget) is not int or not 1<=total_budget<=180:
        raise ValueError("invalid plan size or time budget")
    catalog={}
    for item in items:
        if not isinstance(item,dict) or set(item)!={"task_id","priority","after","earliest","seconds"}:
            raise ValueError("invalid plan entry")
        key=item["task_id"]
        dependencies=item["after"]
        if (not isinstance(key,str) or not wp01.IDENTIFIER.fullmatch(key) or key in catalog
                or not isinstance(dependencies,list) or not all(isinstance(x,str) for x in dependencies)
                or len(set(dependencies))!=len(dependencies)):
            raise ValueError("invalid task or dependency")
        if (type(item["priority"]) is not int or not 0<=item["priority"]<=9
                or type(item["earliest"]) is not int or item["earliest"]<0
                or type(item["seconds"]) is not int or not 1<=item["seconds"]<=30):
            raise ValueError("invalid priority or resource estimate")
        catalog[key]=dict(item)
    if any(not set(value["after"])<=catalog.keys() for value in catalog.values()):
        raise ValueError("missing prerequisite")
    if sum(item["seconds"] for item in catalog.values())>total_budget:
        raise ValueError("resource budget exceeded")
    ordered=[]
    available=set()
    remaining=set(catalog)
    with wp01.transaction(db):
        if any(wp02.gate(db,key,now) for key in catalog):
            raise ValueError("authorization required for planning")
        while remaining:
            eligible=[key for key in remaining if set(catalog[key]["after"])<=available]
            if not eligible:
                raise ValueError("cyclic dependency")
            key=min(eligible,key=lambda k:(-catalog[k]["priority"],catalog[k]["earliest"],k))
            ordered.append(catalog[key])
            available.add(key)
            remaining.remove(key)
        plan_id=uuid4().hex
        db.execute("INSERT INTO execution_plans VALUES(?,?,?)",(plan_id,json.dumps(ordered),now))
        wp01.record(db,"candidate_plan_created",plan_id=plan_id,items=len(ordered),mock_only=True)
    return {"plan_id":plan_id,"candidate":True,"items":ordered}


def plan_item(db,plan_id,task_id):
    x=db.execute("SELECT candidate_json FROM execution_plans WHERE plan_id=?",(plan_id,)).fetchone()
    if x:
        for item in json.loads(x[0]):
            if item["task_id"]==task_id:
                return item
    raise ValueError("task missing from plan")


def checks(db, run, now, verify_files=True):
    entry=plan_item(db,run["plan_id"],run["task_id"])
    if entry["earliest"]>now:
        return "scheduled_time_not_reached"
    delivery_guard=power_guard.enabled(db)
    for dep in entry["after"]:
        prerequisite="SELECT run_id FROM execution_runs WHERE task_id=? AND status='completed' AND stopped=1"
        candidates=db.execute(prerequisite,(dep,)).fetchall()
        if delivery_guard:
            candidates=[candidate for candidate in candidates
                        if power_guard.view(db,candidate["run_id"])["cleanup"]=="released"
                        and qa_runner.view(db,candidate["run_id"])["verdict"]=="passed"]
        if not candidates:
            return "prerequisite_incomplete"
    approval=wp02.admission_reason(db,run["task_id"],now)
    if approval:
        return approval
    source=wp02.scope_record(db,run["task_id"])
    if source["operation"] not in MOCK_OPERATIONS:
        return "mock_operation_not_allowed"
    item=db.execute("SELECT * FROM workspaces WHERE workspace_id=?",(run["workspace_id"],)).fetchone()
    if not item or item["task_id"]!=run["task_id"] or item["source_project"]!=source["project_id"] or item["status"]!="ready":
        return "workspace_unavailable"
    if verify_files:
        try:
            target=workspace.workspace_root(wp01.RUNTIME,item["workspace_id"])
            if workspace.tree(target)!=json.loads(item["manifest"])["tree"]:
                return "workspace_identity_changed"
        except (OSError,ValueError,KeyError):
            return "workspace_identity_unverified"
    if delivery_guard:
        return power_guard.check(db,run["run_id"] if "run_id" in run.keys() else None,now)
    power=db.execute("SELECT ac,deadline FROM mock_power WHERE singleton=1").fetchone()
    if not power or power["ac"]!=1:
        return "mock_power_invalid"
    if now>=power["deadline"]:
        return "mock_time_limit"
    return None


def request(db,plan_id,task_id,workspace_id,now):
    item={"plan_id":plan_id,"task_id":task_id,"workspace_id":workspace_id}
    ident=uuid4().hex
    with wp01.transaction(db):
        if db.execute("SELECT 1 FROM execution_runs WHERE task_id=?",(task_id,)).fetchone():
            raise ValueError("run already exists")
        reason=checks(db,item,now)
        if reason:
            raise ValueError(reason)
        db.execute("INSERT INTO execution_runs(run_id,task_id,workspace_id,plan_id,generation,status) "
                   "VALUES(?,?,?,?,1,'requested')",(ident,task_id,workspace_id,plan_id))
        wp01.record(db,"mock_execution_requested",task_id=task_id,run_id=ident)
    return ident


def claim(db, run_id, worker_id, now):
    with wp01.transaction(db):
        current=row(db,run_id)
        if current["status"]!="requested":
            return False
        reason=checks(db,current,now)
        if reason:
            db.execute("UPDATE execution_runs SET status='blocked',stop_reason=?,stopped=1 WHERE run_id=?",(reason,run_id))
            wp01.record(db,"mock_claim_refused",task_id=current["task_id"],run_id=run_id,reason=reason)
            return False
        changed=db.execute("UPDATE execution_runs SET status='running',worker_id=?,heartbeat_at=? "
                           "WHERE run_id=? AND status='requested'",(worker_id,now,run_id)).rowcount
        if changed:
            wp01.record(db,"mock_claimed",task_id=current["task_id"],run_id=run_id,worker=worker_id,
                        generation=current["generation"],
                        approval_id=wp02.latest(db,current["task_id"])["approval_id"])
        return changed==1


def launch_owner(db, run_id, worker_id):
    current=row(db,run_id)
    if current["status"]!="running" or current["worker_id"]!=worker_id or current["cancel_at"] is not None:
        raise ValueError("execution ownership or cancellation changed")
    if checks(db,current,int(time.time())):
        raise ValueError("launch policy blocked")
    if power_guard.enabled(db) and power_guard.view(db,run_id)!=dict(provider="mock",acquisition="acquired",cleanup="pending"):
        raise ValueError("mock power lease unavailable")
    grant=wp02.latest(db,current["task_id"])
    if grant is None or claim_approval(db,current)!=grant["approval_id"]:
        raise ValueError("authorization version changed")
    return current


def claim_approval(db,current):
    for event in db.execute("SELECT details FROM events WHERE task_id=? AND kind='mock_claimed' ORDER BY event_id DESC",
                            (current["task_id"],)):
        detail=json.loads(event[0])
        if detail.get("run_id")==current["run_id"] and detail.get("worker")==current["worker_id"]:
            return detail.get("approval_id")
    return None


@contextmanager
def launch_gate(db,run_id,worker_id,stage,permit,qa_mode=None):
    """Serialize revoke/scope writers with resume, then commit the launch permit."""
    with wp01.transaction(db):
        current=launch_owner(db,run_id,worker_id)
        if stage:
            db.execute("UPDATE execution_runs SET child_stage=?,child_started_at=?,heartbeat_at=? WHERE run_id=?",
                       (stage,time.monotonic(),time.time(),run_id))
        qa_evidence={}
        if stage==3 and power_guard.enabled(db):
            if type(qa_mode) is not str or qa_mode not in qa_runner.MODES:
                raise ValueError("QA mode not approved")
            qa_evidence={"qa_mode":qa_mode,"qa_tool":qa_runner.TOOL}
        wp01.record(db,"mock_launch_permitted",task_id=current["task_id"],run_id=run_id,
                    generation=current["generation"],stage=stage,worker=worker_id,permit=permit,
                    ordered_ns=time.time_ns(),**qa_evidence)
        yield


def consume_launch(db,run_id,worker_id,stage,permit):
    """A resumed process does no fixture work until its permit commits."""
    if re.fullmatch(r"[a-f0-9]{32}",permit) is None:
        raise ValueError("invalid launch permit")
    with wp01.transaction(db):
        current=launch_owner(db,run_id,worker_id)
        permitted=False
        for event in db.execute("SELECT kind,details FROM events WHERE task_id=? AND kind IN "
                                "('mock_launch_permitted','mock_launch_consumed')",(current["task_id"],)):
            details=json.loads(event["details"])
            if details.get("permit")!=permit:
                continue
            if event["kind"]=="mock_launch_consumed":
                raise ValueError("launch permit already consumed")
            permitted=(details.get("run_id"),details.get("generation"),details.get("stage"),details.get("worker"))==(
                run_id,current["generation"],stage,worker_id)
        if not permitted:
            raise ValueError("committed launch permit unavailable")
        wp01.record(db,"mock_launch_consumed",task_id=current["task_id"],run_id=run_id,
                    stage=stage,permit=permit,ordered_ns=time.time_ns())


def checkpoint(db,run_id,worker_id,stage, before_commit=None):
    with wp01.transaction(db):
        current=row(db,run_id)
        if (current["status"]!="running" or current["worker_id"]!=worker_id
                or current["cancel_at"] is not None or stage not in PHASES):
            raise ValueError("stale or unauthorized checkpoint")
        if checks(db,current,int(time.time()),verify_files=False):
            raise ValueError("safety policy changed before checkpoint")
        stages=[r[0] for r in db.execute("SELECT stage FROM stage_results WHERE task_id=? ORDER BY stage",(current["task_id"],))]
        if stages!=list(range(1,stage)):
            raise ValueError("invalid checkpoint order")
        db.execute("INSERT INTO stage_results VALUES(?,?,?,?)",
                   (current["task_id"],stage,current["generation"],f"fictional-stage-{stage}"))
        if before_commit:
            before_commit()
        db.execute("UPDATE execution_runs SET heartbeat_at=? WHERE run_id=?",(time.time(),run_id))


def cancel(db,run_id,when=None):
    when=time.time_ns() if when is None else when
    with wp01.transaction(db):
        current=row(db,run_id)
        if current["status"] not in ("requested","running"):
            wp01.record(db,"mock_cancel_too_late",task_id=current["task_id"],run_id=run_id)
            return "too_late"
        if current["cancel_at"] is not None:
            return current["cancel_result"]
        if current["status"]=="requested":
            db.execute("UPDATE execution_runs SET cancel_at=?,cancel_result='honored',status='cancelled',stop_reason='cancel',stopped=1 WHERE run_id=?",
                       (when,run_id))
            outcome="honored"
        else:
            db.execute("UPDATE execution_runs SET cancel_at=?,cancel_result='pending' WHERE run_id=?",(when,run_id))
            outcome="pending"
        wp01.record(db,"mock_cancel_requested",task_id=current["task_id"],run_id=run_id,result=outcome)
        return outcome


def cancellation_outcome(current,reason,detected,stopped):
    asked=current["cancel_at"]
    boundary=(current["worker_completed_at"] or detected) if reason=="normal" else detected
    first=asked is not None and asked<=boundary
    result=("none" if asked is None else "unconfirmed" if not stopped else "honored" if first else "too_late")
    return ("cancel" if first else reason),result


def stop_terminal_status(stopped,reason,stage_count,code):
    if not stopped:
        return "review"
    if reason=="cancel":
        return "cancelled"
    if reason=="normal" and stage_count==3 and code==0:
        return "completed"
    if reason=="worker_interrupted":
        return "interrupted"
    if reason in ("worker_timeout","child_timeout","worker_failed"):
        return "failed"
    return "blocked"


def finish(db,run_id,reason,detected,counts,code,receipt=None,reconciled=False,locked=False):
    with nullcontext() if locked else wp01.transaction(db):
        current=row(db,run_id)
        if current["status"]!="running":
            return
        stopped=counts is not None and counts["active"]==0
        observed_reason=reason
        reason,cancel_result=cancellation_outcome(current,reason,detected,stopped)
        stage_count=db.execute("SELECT count(*) FROM stage_results WHERE task_id=?",(current["task_id"],)).fetchone()[0]
        status=stop_terminal_status(stopped,reason,stage_count,code)
        db.execute("UPDATE execution_runs SET status=?,stop_reason=?,stopped=?,cancel_result=?,cleanup=? WHERE run_id=?",
                   (status,reason,int(stopped),cancel_result,"retained" if stopped else "unconfirmed",run_id))
        wp01.record(db,"mock_stop_recorded",task_id=current["task_id"],run_id=run_id,
                    reason=reason,observed_reason=observed_reason,detected_ns=detected,cancel_result=cancel_result,
                    job=counts,exit_code=code,status=status,
                    stop_event_id=receipt["event_id"] if receipt else None,reconciled=reconciled)


def reconcile(db,runtime,run_id):
    with wp01.transaction(db):
        current=row(db,run_id)
        proof=stop_journal.read(approved_runtime(runtime),current)
        if proof is None:
            raise ValueError("confirmed stop receipt unavailable; manual review required")
        newer=db.execute("SELECT 1 FROM execution_runs WHERE task_id=? AND generation>?",
                         (current["task_id"],current["generation"])).fetchone()
        if newer:
            raise ValueError("receipt superseded by a newer execution")
        if current["status"]!="running":
            for event in db.execute("SELECT details FROM events WHERE task_id=? AND kind='mock_stop_recorded'",
                                    (current["task_id"],)):
                detail=json.loads(event[0])
                if detail.get("run_id")==run_id and detail.get("stop_event_id")==proof["event_id"]:
                    return {"status":current["status"],"reconciled":True,"duplicate":True}
            raise ValueError("receipt conflicts with terminal state")
        finish(db,run_id,proof["reason"],proof["detected_ns"],proof["job"],proof["exit_code"],
               receipt=proof,reconciled=True,locked=True)
        return {"status":row(db,run_id)["status"],"reconciled":True,"duplicate":False}


def run_view(db,runtime,run_id):
    current=row(db,run_id)
    result={k:v for k,v in dict(current).items() if k!="worker_id"}
    if current["status"]=="running":
        try:
            available=stop_journal.read(runtime,current) is not None
        except (OSError,ValueError):
            available=False
        result["storage_status"]="running"
        result["status"]="review_pending" if available else "running_unverified"
        result["reconciliation_required"]=available
    return result


def recover(db,run_id,now,unknown=False):
    with wp01.transaction(db):
        current=row(db,run_id)
        if (current["status"]!="interrupted" or current["stopped"]!=1 or current["generation"]!=1
                or db.execute("SELECT 1 FROM execution_runs WHERE task_id=? AND generation=2",(current["task_id"],)).fetchone()):
            raise ValueError("no verified eligible stopped generation")
        if power_guard.enabled(db):
            if power_guard.view(db,run_id)["cleanup"] not in ("released","not_required"):
                raise ValueError("mock power cleanup requires review before recovery")
            if current["child_stage"]==3 and qa_runner.view(db,run_id)["verdict"]!="passed":
                raise ValueError("unfinished QA requires manual review before recovery")
        proof=stop_journal.read(approved_runtime(wp01.RUNTIME),current)
        matched=False
        for event in db.execute("SELECT details FROM events WHERE task_id=? AND kind='mock_stop_recorded'",
                                (current["task_id"],)):
            detail=json.loads(event[0])
            if detail.get("run_id")==run_id:
                if detail.get("reconciled"):
                    raise ValueError("reconciled local stop requires manual review before recovery")
                if proof and detail.get("stop_event_id")==proof["event_id"]:
                    matched=True
        if not matched:
            raise ValueError("durable stop evidence unavailable")
        if unknown:
            db.execute("UPDATE execution_runs SET status='review' WHERE run_id=?",(run_id,))
            wp01.record(db,"mock_manual_review",task_id=current["task_id"],run_id=run_id,reason="unknown_external_outcome")
            return None
        reason=checks(db,current,now)
        if reason:
            raise ValueError(reason)
        stages=[r[0] for r in db.execute("SELECT stage FROM stage_results WHERE task_id=? ORDER BY stage",(current["task_id"],))]
        if stages!=list(range(1,len(stages)+1)):
            raise ValueError("checkpoint consistency unverified")
        new=uuid4().hex
        db.execute("INSERT INTO execution_runs(run_id,task_id,workspace_id,plan_id,generation,status) "
                   "VALUES(?,?,?,?,2,'requested')",(new,current["task_id"],current["workspace_id"],current["plan_id"]))
        wp01.record(db,"mock_recovery_requested",task_id=current["task_id"],run_id=new,generation=2,resume_after=len(stages))
        return new


def mock_stage(runtime,run_id,worker_id,stage,permit,mode):
    wp01.RUNTIME=approved_runtime(runtime)
    stage=int(stage)
    if stage not in PHASES:
        return 6
    with wp01.store() as db:
        consume_launch(db,run_id,worker_id,stage,permit)
    marker=wp01.checked(wp01.RUNTIME / ("mock-work-"+permit+".marker"),missing=True)
    with wp01.inspector.WindowsPublisher().directory(wp01.RUNTIME),marker.open("xb") as stream:
        stream.write(b"fictional stage started\n")
    seconds=8 if mode=="child-timeout" or (mode=="qa-timeout" and stage==3) else 2 if mode=="long" else 0.04
    time.sleep(seconds)
    if stage==3:
        with wp01.store() as db:
            if power_guard.enabled(db):
                return qa_runner.execute_stage(db,run_id,mode,permit)
    return 0


def worker(runtime,run_id,worker_id,mode,permit):
    wp01.RUNTIME=approved_runtime(runtime)
    with wp01.store() as db:
        consume_launch(db,run_id,worker_id,0,permit)
        current=row(db,run_id)
        last=db.execute("SELECT COALESCE(MAX(stage),0) FROM stage_results WHERE task_id=?",(current["task_id"],)).fetchone()[0]
        if mode=="hang":
            time.sleep(8)
            return 7
        if mode=="fail":
            return 7
        for stage in range(last+1,4):
            if mode=="preinsert" and stage==2:
                return 41
            stage_permit=uuid4().hex
            try:
                with Job() as phase, wp01.trusted_tool("python",sys.executable) as python:
                    proc=phase.start(python,(str(Path(__file__).absolute()),"--internal-stage",str(runtime),
                                              run_id,worker_id,str(stage),stage_permit,mode),runtime,
                                     launch_guard=lambda:launch_gate(db,run_id,worker_id,stage,stage_permit,qa_mode=mode))
                    code=wait_exit(proc,10)
                    # NSA-IQA-04: bounded confirmation that the Job is empty, not one sample.
                    phase_active=settled_active(phase)
                if stage==3 and power_guard.enabled(db):
                    qa_runner.record_exit(db,run_id,code,phase_active)
                    if code not in (0,3,4):
                        return 6
                elif code!=0:
                    return 6
            except (OSError,ValueError,sqlite3.Error,RuntimeError):
                return 6
            def interrupt():
                if mode=="uncommitted" and stage==2:
                    os._exit(41)
            checkpoint(db,run_id,worker_id,stage,interrupt)
            if mode=="committed" and stage==2:
                return 41
            with wp01.transaction(db):
                db.execute("UPDATE execution_runs SET child_started_at=NULL WHERE run_id=?",(run_id,))
        with wp01.transaction(db):
            db.execute("UPDATE execution_runs SET worker_completed_at=? WHERE run_id=?",(time.time_ns(),run_id))
    return 0


def supervise(db,runtime,run_id,mode="normal",hard_limit=30,stop_hook=None):
    # WP02-R05 (PR-1): a thread left at raised priority takes no further work; checked before
    # any claim, so no run is left claimed without a supervisor.
    if threading.get_ident() in UNRESTORED_PRIORITY_THREADS:
        return {"started":False,"reason":"supervisor_thread_priority_unrestored"}
    if not 0<hard_limit<=30:
        raise ValueError("invalid supervisor maximum")
    runtime=approved_runtime(runtime)
    worker_id=uuid4().hex
    # Read policy and claim atomically, then recheck before resuming the suspended child.
    if not claim(db,run_id,worker_id,int(time.time())):
        return {"started":False}
    if not power_guard.enabled(db):
        return supervise_claimed(db,runtime,run_id,worker_id,mode,hard_limit,stop_hook)
    task_id=row(db,run_id)["task_id"]
    provider=power_guard.MockPower()
    try:
        denied=power_guard.acquire(db,run_id,task_id,int(time.time()),provider)
        if denied:
            finish(db,run_id,denied,time.time_ns(),{"active":0,"total":0},None)
            return {"started":False,"reason":denied}
        return supervise_claimed(db,runtime,run_id,worker_id,mode,hard_limit,stop_hook)
    finally:
        try:
            current=row(db,run_id)
            if current["status"]=="completed" or current["child_stage"]==3:
                qa_runner.preserve_workspace(db,run_id)
        finally:
            power_guard.release(db,run_id,task_id,provider)


# WP03 spec plan: the Supervisor polls about every 35 ms and stops a stage child at 4.85 s.
POLL_SECONDS=.035
CHILD_DETECTION_SECONDS=4.85
# WP02-R03 (P-01, K4, K5): directly observed Supervisor events, all time.monotonic()
# (QueryPerformanceCounter, system-wide, so the worker's child_started_at is on the same clock).
TIMING_EVENTS=("supervisor_start","worker_resumed","child_started","detected","stop_command",
               "job_zero_confirmed","worker_handle_done","receipt_published","finished","supervisor_end")


def next_poll(now,launch,hard_limit,child_started):
    """Sleep at most POLL_SECONDS but never past the next deadline (R03-03: no quantization lag)."""
    deadlines=[launch+hard_limit]
    if child_started is not None:
        deadlines.append(child_started+CHILD_DETECTION_SECONDS)
    return max(.001,min([POLL_SECONDS]+[d-now for d in deadlines if d>now]))


def timing_record(marks,reason,hard_limit):
    """Event offsets from supervisor_start. Events that were not observed stay None, never 0.

    child_to_job_zero_seconds (K4): stage timer start -> Supervisor observed the Job empty. It is an
    upper bound of the true moment (observation follows the event) and is None unless both were seen.
    detection_latency_seconds (K5): how long after the applicable deadline the timeout was detected.
    """
    base=marks["supervisor_start"]
    rel={k:(round(marks[k]-base,4) if marks.get(k) is not None else None) for k in TIMING_EVENTS}
    child,zero,seen=marks.get("child_started"),marks.get("job_zero_confirmed"),marks.get("detected")
    to_zero=round(zero-child,4) if reason=="child_timeout" and None not in (child,zero) else None
    if reason=="child_timeout" and None not in (child,seen):
        latency=round(seen-child-CHILD_DETECTION_SECONDS,4)
    elif reason=="worker_timeout" and seen is not None:
        latency=round(seen-base-hard_limit,4)
    else:
        latency=None
    clock=time.get_clock_info("monotonic")
    return {"timing_version":1,"child_to_job_zero_seconds":to_zero,"detection_latency_seconds":latency,
            "timing":{"events":rel,"clock":clock.implementation,"resolution_seconds":clock.resolution,
                      "observation":"direct Supervisor samples; job_zero_confirmed and worker_handle_done are "
                                    "observation times (upper bounds); child_started is written by the worker "
                                    "immediately before the stage child is resumed"}}


THREAD_PRIORITY_HIGHEST=2
THREAD_PRIORITY_ERROR_RETURN=0x7FFFFFFF


# WP02-R05 (PR-1): threads whose priority could not be restored. They must not take further
# supervisions until reviewed; keyed by threading.get_ident() (identifiers are reused only
# after a thread ends, when the priority no longer matters).
UNRESTORED_PRIORITY_THREADS=set()


class ThreadPriorityApi:
    """Win32 calls for the current thread only. Separate so tests can substitute failures."""

    def __init__(self):
        import ctypes
        self.kernel=ctypes.WinDLL("kernel32",use_last_error=True)
        self.kernel.GetCurrentThread.restype=ctypes.c_void_p
        self.thread=ctypes.c_void_p(self.kernel.GetCurrentThread())

    def get(self):
        value=self.kernel.GetThreadPriority(self.thread)
        return None if value==THREAD_PRIORITY_ERROR_RETURN else value

    def set(self,value):
        return bool(self.kernel.SetThreadPriority(self.thread,value))


class SupervisorPriority:
    """R03-03 / R05: run the supervising thread at THREAD_PRIORITY_HIGHEST while it supervises.

    Only the calling thread, only for the duration. Needs no privilege and changes no system
    setting; worker and stage processes keep their normal priority. Final status is one of:
      unavailable          priority API could not be loaded (supervision continues)
      query_failed         current priority unknown, nothing changed
      already_at_or_above  current priority >= HIGHEST, nothing changed (PR-2: never lowered)
      raise_failed         SetThreadPriority failed, nothing changed
      restored             raised and restored to the recorded original
      restore_failed       raised, restore failed twice: thread marked, needs_review (PR-1)
    """

    def __init__(self,api_factory=ThreadPriorityApi):
        self.api_factory=api_factory
        self.api=None
        self.state={"requested":"THREAD_PRIORITY_HIGHEST","before":None,"raised":False,"restored":None,
                    "restore_attempts":0,"status":None,"needs_review":False,"thread":threading.get_ident()}

    def raise_(self):
        try:
            self.api=self.api_factory()
            before=self.api.get()
        except (OSError,AttributeError):
            self.state["status"]="unavailable"
            return self.state
        self.state["before"]=before
        if before is None:
            self.state["status"]="query_failed"
        elif before>=THREAD_PRIORITY_HIGHEST:
            self.state["status"]="already_at_or_above"
        elif self.api.set(THREAD_PRIORITY_HIGHEST):
            self.state["raised"]=True
            self.state["status"]="raised"
        else:
            self.state["status"]="raise_failed"
        return self.state

    def restore(self):
        if not self.state["raised"] or self.state["restored"] is not None:
            return self.state
        for _ in range(2):  # one retry
            self.state["restore_attempts"]+=1
            try:
                ok=self.api.set(self.state["before"])
            except (OSError,AttributeError):
                ok=False
            if ok:
                self.state.update(restored=True,status="restored")
                return self.state
        self.state.update(restored=False,status="restore_failed",needs_review=True)
        UNRESTORED_PRIORITY_THREADS.add(self.state["thread"])
        return self.state


def record_priority_problem(db,run_id,state):
    """Best effort: a failed restore must leave a durable trace, but never mask the stop outcome."""
    try:
        with wp01.transaction(db):
            wp01.record(db,"mock_supervisor_priority_unrestored",run_id=run_id,priority=state)
    except (sqlite3.Error,ValueError):
        pass


def supervise_claimed(db,runtime,run_id,worker_id,mode,hard_limit,stop_hook,priority_factory=SupervisorPriority):
    priority=priority_factory()
    priority.raise_()
    try:
        result=_supervise_claimed(db,runtime,run_id,worker_id,mode,hard_limit,stop_hook)
    except BaseException as exc:
        state=priority.restore()  # PR-3: exceptions and abnormal exits restore and report too
        exc.add_note("supervisor_priority="+json.dumps(state,sort_keys=True))
        if state["needs_review"]:
            record_priority_problem(db,run_id,state)
        raise
    state=priority.restore()
    result["supervisor_priority"]=state
    if state["needs_review"]:
        result["needs_review"]=True  # PR-1: never reported as fully normal
        record_priority_problem(db,run_id,state)
    return result


def _supervise_claimed(db,runtime,run_id,worker_id,mode,hard_limit,stop_hook):
    planned_seconds=plan_item(db,row(db,run_id)["plan_id"],row(db,run_id)["task_id"])["seconds"]
    hard_limit=min(hard_limit,planned_seconds,29.8)
    launch=time.monotonic()
    marks={"supervisor_start":launch}
    reason="worker_failed"
    code=None
    counts=None
    detected=time.time_ns()
    child_period=None
    try:
        with Job() as job,wp01.trusted_tool("python",sys.executable) as python:
            permit=uuid4().hex
            try:
                proc=job.start(python,(str(Path(__file__).absolute()),"--internal-worker",str(runtime),run_id,worker_id,mode,permit),
                               runtime,launch_guard=lambda:launch_gate(db,run_id,worker_id,0,permit))
            except (ValueError,sqlite3.Error,RuntimeError):
                reason="launch_safety_changed"
                counts=job.wait_empty(5)
                code=job.last_start_exit
                detected=time.time_ns()
            else:
                marks["worker_resumed"]=time.monotonic()
                try:
                    while True:
                        live=row(db,run_id)
                        code=exit_code(proc)
                        mono=time.monotonic()
                        if live["child_started_at"] is not None:
                            marks["child_started"]=live["child_started_at"]
                        if code is not None:
                            reason={0:"normal",41:"worker_interrupted",6:"launch_coordination_failed"}.get(code,"worker_failed")
                            if code:
                                reason=checks(db,live,int(time.time()),verify_files=False) or reason
                        elif mono-launch>=hard_limit:
                            reason="worker_timeout"
                        elif live["child_started_at"] is not None and mono-live["child_started_at"]>=CHILD_DETECTION_SECONDS:
                            reason="child_timeout"
                        elif live["cancel_at"] is not None:
                            reason="cancel"
                        else:
                            reason=checks(db,live,int(time.time()),verify_files=False)
                        if reason:
                            detected=time.time_ns()
                            marks["detected"]=mono
                            break
                        time.sleep(next_poll(time.monotonic(),launch,hard_limit,live["child_started_at"]))
                except (sqlite3.Error,ValueError,OSError):
                    reason="safety_observation_unavailable"
                    detected=time.time_ns()
                    marks["detected"]=time.monotonic()
                if job.counts()["active"]:
                    marks["stop_command"]=time.monotonic()
                    counts=job.stop(5)
                else:
                    counts=job.counts()
                if counts["active"]==0:
                    marks["job_zero_confirmed"]=time.monotonic()
                code=wait_exit(proc,1)
                marks["worker_handle_done"]=time.monotonic()
                if reason=="child_timeout":
                    # Legacy field, unchanged meaning: stage timer -> after the worker handle wait.
                    child_period=round(marks["worker_handle_done"]-live["child_started_at"],3)
                if stop_hook:
                    stop_hook(detected)
    except (OSError,TimeoutError):
        finish(db,run_id,"stop_unconfirmed",detected,None,code)
        marks["finished"]=marks["supervisor_end"]=time.monotonic()
        return {"started":True,"reason":"stop_unconfirmed","job":None,**timing_record(marks,"stop_unconfirmed",hard_limit)}
    receipt=None
    try:
        receipt=stop_journal.recorded(row(db,run_id),reason,detected,counts,code)
        stop_journal.publish(runtime,receipt)
        marks["receipt_published"]=time.monotonic()
    except (ValueError,OSError,sqlite3.Error):
        # Do not present an unpublishable observation as durable or recoverable.
        finish(db,run_id,"stop_evidence_unavailable",detected,None,code)
        marks["finished"]=marks["supervisor_end"]=time.monotonic()
        return {"started":True,"reason":"stop_evidence_unavailable","job":counts,"durable_stop":False,
                **timing_record(marks,reason,hard_limit)}
    # Retry a rolled-back finalization once only while this supervisor owns
    # directly observed process-stop evidence.
    for attempt in range(2):
        try:
            finish(db,run_id,reason,detected,counts,code,receipt=receipt)
            break
        except sqlite3.Error:
            if attempt:
                raise
    marks["finished"]=time.monotonic()
    marks["supervisor_end"]=time.monotonic()
    return {"started":True,"reason":reason,"job":counts,"exit_code":code,
            "elapsed_seconds":round(marks["supervisor_end"]-launch,3),"poll_seconds":POLL_SECONDS,
            "detected_ns":detected,"child_to_stop_seconds":child_period,**timing_record(marks,reason,hard_limit)}


def main(argv):
    parser=wp01.PrivateParser(prog="wp03",description="WP03 fictional supervisor")
    command=argv[0]
    parser.add_argument("command",choices=sorted(COMMANDS))
    if command=="plan":
        parser.add_argument("--budget",type=int,default=90)
    elif command=="mock-power":
        parser.add_argument("ac",choices=("on","off"))
        parser.add_argument("--seconds",type=int,required=True)
        parser.add_argument("--battery",choices=("absent","present","unknown"))
        parser.add_argument("--percent",type=int,choices=range(101),metavar="0..100")
        parser.add_argument("--minimum",type=int,choices=range(101),metavar="0..100")
    elif command in ("run","request"):
        parser.add_argument("plan_id")
        parser.add_argument("task_id")
        parser.add_argument("workspace_id")
    elif command!="fixture-init":
        parser.add_argument("identity")
        if command=="recover":
            parser.add_argument("--unknown-outcome",action="store_true")
    args=parser.parse_args(argv)
    if command=="fixture-init":
        raise ValueError("select a new --wp03-fixture for initialization")
    approved_runtime(wp01.RUNTIME)
    with wp01.store() as db:
        if db.execute("PRAGMA user_version").fetchone()[0] not in (3,4):
            raise ValueError("WP03 fixture schema required")
        now=int(time.time())
        if command=="plan":
            result=make_plan(db,wp01.parse_task_input(),now,args.budget)
        elif command=="plan-status":
            item=db.execute("SELECT candidate_json FROM execution_plans WHERE plan_id=?",(args.identity,)).fetchone()
            if not item:
                raise ValueError("unknown plan")
            result={"candidate":True,"items":json.loads(item[0])}
        elif command=="mock-power":
            if not 1<=args.seconds<=180:
                raise ValueError("invalid mock time limit")
            synthetic_policy=any(value is not None for value in (args.battery,args.percent,args.minimum))
            use_policy=power_guard.enabled(db)
            if synthetic_policy and (not use_policy or args.battery is None or args.minimum is None
                    or (args.battery=="present") != (args.percent is not None)):
                raise ValueError("complete WP04 battery policy required")
            with wp01.transaction(db):
                db.execute("INSERT OR REPLACE INTO mock_power VALUES(1,?,?)",(int(args.ac=="on"),now+args.seconds))
                if synthetic_policy:
                    db.execute("INSERT OR REPLACE INTO power_policy VALUES(1,?,?,?)",(args.battery,args.percent,args.minimum))
                elif use_policy:
                    db.execute("INSERT OR IGNORE INTO power_policy VALUES(1,'absent',NULL,0)")
            result={"mock":True}
        elif command in ("request","run"):
            ident=request(db,args.plan_id,args.task_id,args.workspace_id,now)
            result={"run_id":ident,"mock":True}
            if command=="run":
                result.update(supervise(db,wp01.RUNTIME,ident))
                result["status"]=row(db,ident)["status"]
        elif command=="supervise":
            result=supervise(db,wp01.RUNTIME,args.identity)
            result["status"]=row(db,args.identity)["status"]
        elif command=="cancel":
            result={"cancel":cancel(db,args.identity)}
        elif command=="recover":
            result={"run_id":recover(db,args.identity,now,args.unknown_outcome),"mock":True}
        elif command=="checkpoint":
            result=[dict(x) for x in db.execute("SELECT * FROM stage_results WHERE task_id=? ORDER BY stage",(args.identity,))]
        elif command=="reconcile":
            result=reconcile(db,wp01.RUNTIME,args.identity)
        else:
            result=run_view(db,wp01.RUNTIME,args.identity)
        wp01.print_json(result)
        return 2 if command in ("run","supervise") and result.get("status")!="completed" else 0


if __name__=="__main__":
    try:
        if len(sys.argv)==7 and sys.argv[1]=="--internal-worker":
            raise SystemExit(worker(*sys.argv[2:]))
        if len(sys.argv)==8 and sys.argv[1]=="--internal-stage":
            raise SystemExit(mock_stage(*sys.argv[2:]))
    except (OSError,ValueError,sqlite3.Error,TimeoutError):
        raise SystemExit(7)
    raise SystemExit(2)
