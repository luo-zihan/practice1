"""WP01 management CLI and SQLite contract."""
import argparse
from collections import Counter
from contextlib import closing, contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from uuid import uuid4

import inspector

if __name__ == "__main__":
    sys.modules["wp01"] = sys.modules[__name__]

ROOT = Path(__file__).absolute().parents[1]
RUNTIME = ROOT / "runtime"
OPERATIONS = frozenset(("inspect", "test"))
PINS = {
    "python": "7679e53fa969789309e81fdad0d52b8cda5f83c9abf7cb31a3c58bf24b31e264",
    "git": "22fead8244ef3a7225fb800099a4e43eca8bcec0466774917669599c2f19a05a",
}
IDENTIFIER = re.compile(r"[a-zA-Z0-9_-]{1,80}\Z")


def checked(path, missing=False):
    path = Path(path)
    if not path.is_absolute() or not re.fullmatch(r"[A-Za-z]:\\", path.anchor):
        raise ValueError("local absolute path required")
    if any(part.rstrip(" .") != part or part in (".", "..") or ":" in part
           for part in path.parts[1:]):
        raise ValueError("unsafe path component")
    for item in reversed((path,*path.parents)):
        try:
            if inspector.reparse(item):
                raise ValueError("reparse point rejected")
        except FileNotFoundError:
            if item != path or not missing:
                raise
    if path.resolve() != path:
        raise ValueError("unsafe resolved path")
    return path


@contextmanager
def trusted_tool(name, candidate):
    if name not in PINS:
        raise ValueError("unknown tool")
    path=checked(candidate)
    if path.name.casefold()!=name+".exe" or not path.is_file():
        raise ValueError("unexpected executable")
    api=inspector.WindowsPublisher()
    api.check_volume(path.anchor)
    with api.directory(path.parent),api.hold(path,0x80000000,1,3,allow_hardlinks=True):
        with path.open("rb") as f:
            if hashlib.file_digest(f,"sha256").hexdigest()!=PINS[name]:
                raise ValueError("approved executable digest changed")
        yield path


def environment(git_path=None):
    checked(RUNTIME)
    def tool(name, path):
        if path is None:
            return inspector.outcome(False,{},"No candidate supplied",status="NOT VERIFIED")
        try:
            with trusted_tool(name,path) as exe:
                evidence={"path":inspector.anonymous_path(exe),"sha256":PINS[name]}
                if name=="python":
                    if not Path(sys.executable).samefile(exe):
                        raise ValueError("runner mismatch")
                    evidence["version"]=".".join(map(str,sys.version_info[:3]))
                else:
                    state,code,out=inspector.run_in_windows_job(exe,("--version",),5,cwd=RUNTIME)
                    match=re.fullmatch(r"git version ([0-9A-Za-z.]+)",out.decode("utf-8").strip())
                    if state!="ok" or code!=0 or not match:
                        raise ValueError("version verification failed")
                    evidence["version"]=match[1]
                return inspector.outcome(True,evidence,"Approved executable verified")
        except (OSError,ValueError):
            return inspector.outcome(False,{},"Tool verification failed",status="BLOCKED")

    probes={1:inspector.windows_system,2:lambda:tool("python",sys.executable),
            7:lambda:tool("git",git_path),8:inspector.sqlite,10:inspector.power,
            11:lambda:inspector.outcome(True,{"root":"<MVP>","runtime":"<MVP>/runtime"},"Local runtime boundary")}
    rows=[]
    at=inspector.timestamp()
    for i,title in enumerate(inspector.TITLES,1):
        try:
            if i==14:
                value=inspector.privacy(rows)
            elif i in probes:
                value=probes[i]()
            else:
                value=inspector.outcome(False,{},"Outside active WP01 probes",status="NOT VERIFIED")
            status,evidence,summary,limit=value
        except (OSError,ValueError):
            status,evidence,summary,limit="NOT VERIFIED",{},"Probe unavailable",""
        rows.append(inspector.scrub(dict(check_id=f"ENV-{i:02}",title=title,status=status,
                                         evidence=evidence,summary=summary,limitation=limit,checked_at=at)))
    tally=Counter(row["status"] for row in rows)
    return dict(version="WP01-01",checked_at=at,checks=rows,
                counts={name:tally[name] for name in inspector.STATUSES})


@contextmanager
def transaction(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


@contextmanager
def store():
    runtime=checked(RUNTIME)
    api=inspector.WindowsPublisher()
    api.check_volume(runtime.anchor)
    with api.directory(runtime):
        path=checked(runtime/"control.db",missing=True)
        for item in (path,*[path.with_name(path.name+s) for s in ("-journal","-wal","-shm")]):
            checked(item,missing=True)
            if item.exists() and (not item.is_file() or item.stat().st_nlink!=1):
                raise ValueError("unsafe database object")
        with closing(sqlite3.connect(path,isolation_level=None,timeout=2)) as db:
            db.row_factory=sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            from wp02 import initialize
            initialize(db)
            yield db


def record(db, event_type, project_id=None, task_id=None, **detail):
    db.execute("INSERT INTO events(kind,project_id,task_id,details,created_at) VALUES(?,?,?,?,?)",
               (event_type,project_id,task_id,json.dumps(detail,sort_keys=True),inspector.timestamp()))


def allowed_scope(scope):
    choices=sorted(set(scope))
    if not choices or not set(choices)<=OPERATIONS:
        raise ValueError("operation outside WP01 allowlist")
    return choices


def register(db, name, path, kind, scope):
    if not name.strip() or len(name)>128 or kind not in {"python","generic"}:
        raise ValueError("invalid project metadata")
    scope=allowed_scope(scope)
    p=checked(path)
    if not p.is_dir() or p==ROOT.parent or p==ROOT or not p.is_relative_to(ROOT.parent):
        raise ValueError("path outside approved local project boundary")
    relative=p.relative_to(ROOT.parent)
    head=relative.parts[0].casefold()
    if head.startswith((".","nsa-env-","nsa-poc-")) or (head==ROOT.name.casefold() and not p.is_relative_to(RUNTIME/"projects")):
        raise ValueError("protected project location")
    identity=uuid4().hex
    when=inspector.timestamp()
    with transaction(db):
        db.execute("INSERT INTO projects VALUES(?,?,?,?,?,?,?)",
                   (identity,name,str(p),kind,json.dumps(scope),when,when))
        record(db,"project_registered",identity,kind=kind,scope=scope)
    return identity


def change_scope(db, project_id, scope):
    scope=allowed_scope(scope)
    with transaction(db):
        old=db.execute("SELECT allowed_scope FROM projects WHERE project_id=?",(project_id,)).fetchone()
        if old is None:
            raise ValueError("unknown project")
        db.execute("UPDATE projects SET allowed_scope=?,updated_at=? WHERE project_id=?",
                   (json.dumps(scope),inspector.timestamp(),project_id))
        record(db,"project_scope_changed",project_id,before=json.loads(old[0]),after=scope)


def import_task(db, data):
    # Reject invalid structures without retaining raw, untrusted payloads.
    required={"task_id","project_id","operation","content"}
    if (not isinstance(data,dict) or set(data)!=required or
        not all(type(value) is str for value in data.values()) or
        not IDENTIFIER.fullmatch(data["task_id"]) or
        not IDENTIFIER.fullmatch(data["project_id"]) or
        not 0<len(data["content"])<=65536):
        with transaction(db):
            record(db,"task_import_rejected",reason="invalid_format")
        return "rejected","invalid_format"
    canonical=json.dumps(data,ensure_ascii=False,sort_keys=True,separators=(",",":"))
    digest=hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    identity,project_id=data["task_id"],data["project_id"]
    with transaction(db):
        old=db.execute("SELECT payload_sha256,status,project_id FROM tasks WHERE task_id=?",(identity,)).fetchone()
        if old:
            if old["payload_sha256"]==digest:
                record(db,"task_duplicate",old["project_id"],identity,status=old["status"])
                return old["status"],"duplicate"
            record(db,"task_import_rejected",old["project_id"],identity,reason="identifier_conflict")
            return "rejected","identifier_conflict"
        project=db.execute("SELECT allowed_scope FROM projects WHERE project_id=?",(project_id,)).fetchone()
        if not project:
            record(db,"task_import_rejected",reason="unknown_project")
            return "rejected","unknown_project"
        allowed=data["operation"] in OPERATIONS and data["operation"] in json.loads(project[0])
        state="imported" if allowed else "rejected"
        reason=None if allowed else "operation_not_allowed"
        when=inspector.timestamp()
        db.execute("INSERT INTO tasks VALUES(?,?,?,?,?,?,?,?,?)",
                   (identity,project_id,data["operation"],data["content"],digest,state,reason,when,when))
        record(db,"task_imported" if allowed else "task_import_rejected",project_id,identity,status=state,reason=reason)
        return state,reason


def unique_pairs(pairs):
    data={}
    for key,value in pairs:
        if key in data:
            raise ValueError("duplicate JSON member")
        data[key]=value
    return data


def parse_task_input():
    try:
        raw=sys.stdin.buffer.read(262145)
        if len(raw)>262144:
            return None
        return json.loads(raw.decode("utf-8"),object_pairs_hook=unique_pairs)
    except (UnicodeError,ValueError,RecursionError):
        return None


def print_json(value):
    print(json.dumps(inspector.scrub(value),ensure_ascii=True))


class PrivateParser(argparse.ArgumentParser):
    def error(self, message):
        categories = (
            ("invalid choice", "invalid option value"),
            ("unrecognized arguments", "unknown option or argument"),
            ("are required", "missing required arguments"),
            ("expected", "missing option value"),
            ("invalid", "invalid input format"),
        )
        reason = next((label for marker,label in categories if marker in message),
                      "invalid command syntax")
        self.print_usage(sys.stderr)
        self.exit(2, f"error: {reason}; see --help\n")


def main(argv=None):
    global RUNTIME
    argv = sys.argv[1:] if argv is None else argv
    if argv and argv[0] == "--wp03-fixture":
        from wp03 import FAMILY, COMMANDS as EXEC_COMMANDS, approved_runtime, initialize_runtime, main as execution_cli
        try:
            if len(argv) < 3 or not FAMILY.fullmatch(argv[1]):
                raise ValueError("invalid fixture selector")
            selected = ROOT / "runtime" / argv[1]
            argv = argv[2:]
            if argv == ["fixture-init"]:
                initialize_runtime(selected)
                print_json({"fixture":argv[0],"mock":True})
                return 0
            RUNTIME = approved_runtime(selected)
            if argv[0] in EXEC_COMMANDS:
                return execution_cli(argv)
            from wp04 import COMMANDS as DELIVERY_COMMANDS, main as delivery_cli
            if argv[0] in DELIVERY_COMMANDS:
                return delivery_cli(argv)
        except (OSError, ValueError, sqlite3.Error):
            print_json({"status":"BLOCKED","reason":"invalid fixture, safety gate or execution state"})
            return 2
    from wp02 import COMMANDS, main as safety_cli
    if argv and argv[0] in COMMANDS:
        return safety_cli(argv)
    parser=PrivateParser(prog="wp01",description="Night Shift Agent management",
                         epilog="Safety commands: " + ", ".join(sorted(COMMANDS)))
    sub=parser.add_subparsers(dest="command",required=True)
    inspect=sub.add_parser("inspect")
    inspect.add_argument("--git")
    add=sub.add_parser("project-add")
    add.add_argument("name")
    add.add_argument("path")
    add.add_argument("--kind",choices=("python","generic"),default="python")
    add.add_argument("--allow",nargs="+",required=True)
    change=sub.add_parser("project-scope")
    change.add_argument("project_id")
    change.add_argument("--allow",nargs="+",required=True)
    sub.add_parser("projects")
    sub.add_parser("task-import",help="Read one UTF-8 JSON object from stdin")
    manual=sub.add_parser("task-add")
    for field in ("task_id","project_id","operation","content"):
        manual.add_argument(field)
    sub.add_parser("tasks")
    show=sub.add_parser("task-status")
    show.add_argument("task_id")
    args=parser.parse_args(argv)
    try:
        if args.command=="inspect":
            report=environment(args.git)
            generation=inspector.write_reports(report)
            summary="BLOCKED" if report["counts"]["BLOCKED"] or report["counts"]["FAIL"] else (
                "NOT VERIFIED" if report["counts"]["NOT VERIFIED"] else "PASS")
            print_json({"generation":generation,"status":summary,"counts":report["counts"]})
            return 2 if summary=="BLOCKED" else 0
        with store() as db:
            if args.command=="project-add":
                result={"project_id":register(db,args.name,args.path,args.kind,args.allow)}
            elif args.command=="project-scope":
                change_scope(db,args.project_id,args.allow)
                result={"project_id":args.project_id,"updated":True}
            elif args.command=="projects":
                result=[dict(r) for r in db.execute("SELECT project_id,kind,allowed_scope,created_at,updated_at FROM projects ORDER BY project_id")]
            elif args.command in ("task-import","task-add"):
                raw=parse_task_input() if args.command=="task-import" else {
                    name:getattr(args,name) for name in ("task_id","project_id","operation","content")}
                state,reason=import_task(db,raw)
                print_json({"status":state,"reason":reason})
                return 2 if state=="rejected" else 0
            else:
                query="SELECT task_id,project_id,status,reject_reason,created_at,updated_at FROM tasks"
                if args.command=="tasks":
                    result=[dict(r) for r in db.execute(query+" ORDER BY task_id")]
                else:
                    row=db.execute(query+" WHERE task_id=?",(args.task_id,)).fetchone()
                    if row is None:
                        print_json({"status":"NOT FOUND"})
                        return 2
                    result=dict(row)
            print_json(result)
    except (OSError,ValueError,sqlite3.Error):
        print_json({"status":"BLOCKED","reason":"invalid input, conflicting record or unsafe storage"})
        return 2
    return 0


if __name__=="__main__":
    raise SystemExit(main())
