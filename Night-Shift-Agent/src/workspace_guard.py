"""Registered fixture isolation on local Windows NTFS."""
from contextlib import ExitStack, closing
import configparser
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from uuid import uuid4

import git_boundary
import inspector
import wp01
from wp02 import admission_reason, scope_record

SAFE_SUFFIXES={".py",".txt",".md",".db",".sqlite",".sqlite3"}
DATA_SUFFIXES={".db",".sqlite",".sqlite3"}
FORBIDDEN_PART=re.compile(r"auth|credential|secret|token|login|private|cache|tool_trust",re.I)


def relative_name(name):
    if not isinstance(name,str) or not re.fullmatch(r"[A-Za-z0-9_-]+(?:[./][A-Za-z0-9_-]+)*",name):
        raise ValueError("unsafe file name")
    path=Path(name)
    if path.suffix.lower() not in SAFE_SUFFIXES or any(FORBIDDEN_PART.search(k) for k in path.parts):
        raise ValueError("file outside fixture whitelist")
    return path


def selection(files, databases):
    left=[relative_name(n) for n in files]
    right=[relative_name(n) for n in databases]
    both=left+right
    if (not both or len({str(p).casefold() for p in both})!=len(both)
            or any(p.suffix.lower() in DATA_SUFFIXES for p in left)
            or any(p.suffix.lower() not in DATA_SUFFIXES for p in right)):
        raise ValueError("invalid fixture whitelist")
    return left,right


def file_object(p):
    wp01.checked(p)
    info=p.stat()
    if not p.is_file() or info.st_nlink!=1:
        raise ValueError("non-file or shared file object")
    with p.open("rb") as f:
        digest=hashlib.file_digest(f,"sha256").hexdigest()
    return {"volume":info.st_dev,"id":info.st_ino,"sha256":digest}


def tree(root):
    files={}
    dirs=[]
    wp01.checked(root)
    for directory,folders,names in os.walk(root,followlinks=False):
        current=wp01.checked(Path(directory))
        for name in folders:
            path=wp01.checked(current/name)
            info=path.stat()
            dirs.append([path.relative_to(root).as_posix(),info.st_dev,info.st_ino])
        for name in names:
            path=current/name
            files[path.relative_to(root).as_posix()]=file_object(path)
    info=root.stat()
    return {"identity":[info.st_dev,info.st_ino],"files":files,"directories":sorted(dirs)}


def production_path(runtime, category):
    wp01.checked(runtime)
    if runtime!=wp01.ROOT/"runtime" and not runtime.is_relative_to(wp01.ROOT/"runtime"):
        raise ValueError("outside runtime")
    return runtime/category


def project_root(runtime, path):
    source=wp01.checked(path)
    approved=wp01.checked(production_path(runtime,"projects"))
    if source.parent!=approved or not source.is_dir():
        raise ValueError("only registered fictional runtime projects are supported")
    return source


def workspace_root(runtime, workspace_id):
    if re.fullmatch(r"[a-f0-9]{32}",workspace_id) is None:
        raise ValueError("invalid workspace identification")
    base=production_path(runtime,"workspaces")
    wp01.checked(base,missing=True)
    return base/workspace_id


def backup(source, dest):
    # Run in a bounded, separately owned child. Reading an active WAL needs
    # existing sidecars; the source must never be opened read-write.
    runtime=Path(sys.argv[2])
    projects=wp01.checked(production_path(runtime,"projects"))
    workspaces=wp01.checked(production_path(runtime,"workspaces"))
    source=wp01.checked(source)
    dest=wp01.checked(dest,missing=True)
    if (not source.is_relative_to(projects) or not dest.is_relative_to(workspaces)
            or source.suffix.lower() not in DATA_SUFFIXES or dest.suffix.lower() not in DATA_SUFFIXES
            or os.path.lexists(dest)):
        raise ValueError("unsafe backup paths")
    relative_name(source.relative_to(projects).as_posix())
    relative_name(dest.relative_to(workspaces).as_posix())
    for suffix in ("-wal","-shm","-journal"):
        sidecar=source.with_name(source.name+suffix)
        if os.path.lexists(sidecar):
            wp01.checked(sidecar)
            if not sidecar.is_file() or sidecar.stat().st_nlink!=1:
                raise ValueError("unsafe SQLite sidecar")
    file_object(source)
    with dest.open("xb"):
        pass
    with closing(sqlite3.connect(source.as_uri()+"?mode=ro",uri=True,timeout=1)) as src:
        with closing(sqlite3.connect(dest,timeout=1)) as dst:
            src.backup(dst,pages=32,sleep=.02)
            if dst.execute("PRAGMA integrity_check").fetchone()!=("ok",):
                raise ValueError("invalid SQLite snapshot")
            if dst.execute("PRAGMA foreign_key_check").fetchall():
                raise ValueError("SQLite foreign key violation")
    if source.samefile(dest):
        raise ValueError("shared SQLite object")


def git_command(exe, source, *args):
    # G3B-DEF-01: bounded discovery; used directly only for fixture setup.
    return git_boundary.command(exe,source,*args)


def verified_git(exe, source, *args):
    # G3B-DEF-02: re-bind the repository identity before every work-tree operation.
    return git_boundary.verified_command(exe,source,*args)


def boundary_check(source, target):
    # G3B-DEF-03: no repository marker at or above the source's parent or the
    # workspace parent. The source itself may be the registered repository.
    for location in (source.parent,target.parent):
        result=git_boundary.preflight(location)
        if not result["allowed"]:
            return result
    return None


def validate_git(exe, source, names):
    # NSA-IQA-02: path, administrative directory and configuration policy are
    # checked from the filesystem before any Git process can load them.
    git_boundary.inspect_admin(source)
    # NSA-IQA-01: ancestors are checked from the filesystem; Git never searches them.
    if git_boundary.outer_repositories(source.parent):
        raise git_boundary.BoundaryError("outer_repository_marker")
    admin=wp01.checked(source/".git")
    # Restrict operation to ordinary synthetic repositories with standard local
    # configuration, no alternates, extension state, remote, filter or hooks.
    meta=tree(admin)
    for name in meta["files"]:
        if (name.startswith(("objects/info/","hooks/","modules/")) and not name.endswith(".sample")
                or name in {"commondir","gitdir","config.worktree","shallow","info/grafts","info/attributes"}):
            raise ValueError("unsupported repository configuration")
    cfg=configparser.ConfigParser(interpolation=None)
    cfg.read_string((admin/"config").read_text(encoding="utf-8"))
    if cfg.defaults() or cfg.sections()!=["core"] or not set(cfg["core"])<={"repositoryformatversion","filemode","bare","logallrefupdates","symlinks","ignorecase"}:
        raise ValueError("unsupported repository configuration")
    if cfg["core"].get("bare")!="false" or cfg["core"].get("repositoryformatversion")!="0":
        raise ValueError("unsupported repository type")
    head=verified_git(exe,source,"rev-parse","--verify","HEAD").decode("ascii").strip()
    if not re.fullmatch(r"[a-f0-9]{40}",head):
        raise ValueError("unverified Git HEAD")
    tracked=set()
    for record in verified_git(exe,source,"ls-tree","-rz",head).split(b"\x00"):
        if record:
            kind, name=record.decode("utf-8").split("\t",1)
            if not kind.startswith(("100644 blob ","100755 blob ")):
                raise ValueError("unsupported Git file type")
            tracked.add(relative_name(name).as_posix())
    if tracked!={n.as_posix() for n in names}:
        raise ValueError("Git tree outside exact whitelist")
    return head


def create(db, task_id, now, kind, files, databases, git_path=None, clock=None):
    clock = clock or time.time
    left,right=selection(files,databases)
    if kind not in {"copy","git"} or (kind=="git" and (right or not git_path)):
        raise ValueError("unsupported workspace kind")
    runtime=wp01.RUNTIME
    ident=uuid4().hex
    target=workspace_root(runtime,ident)
    with wp01.transaction(db):
        reason=admission_reason(db,task_id,now)
        if reason:
            if scope_record(db,task_id):
                wp01.record(db,"workspace_refused",task_id=task_id,reason=reason)
            return {"allowed":False,"reason":reason}
        row=scope_record(db,task_id)
        source=project_root(runtime,row["path"])
        project=row["project_id"]
        violation=boundary_check(source,target)
        if violation:
            # Refused before any workspace row, directory or Git call exists.
            wp01.record(db,"workspace_refused",project,task_id,reason="repository_boundary",
                        boundary=violation)
            return {"allowed":False,"reason":"repository_boundary"}
        db.execute("INSERT INTO workspaces VALUES(?,?,?,?,'creating','{}',?)",
                   (ident,task_id,project,kind,inspector.timestamp()))
        wp01.record(db,"workspace_creating",project,task_id,workspace_id=ident)
    try:
        target.parent.mkdir(exist_ok=True)
        wp01.checked(target,missing=True)
        api=inspector.WindowsPublisher()
        with ExitStack() as stack:
            for path in (source.parent,source,target.parent):
                stack.enter_context(api.directory(path))
            if os.path.lexists(target):
                raise ValueError("unexpected workspace target")
            before={}
            for name in left+right:
                p=wp01.checked(source/name)
                for parent in p.parents:
                    if parent==source:
                        break
                    stack.enter_context(api.directory(parent))
                if name in left:
                    stack.enter_context(api.hold(p,0x80000000,1,3))
                before[name.as_posix()]=file_object(p)
            if kind=="git":
                exe=stack.enter_context(wp01.trusted_tool("git",git_path))
                head=validate_git(exe,source,left)
                verified_git(exe,source,"worktree","add","--detach",str(target),head)
            else:
                head=None
                target.mkdir()
                stack.enter_context(api.directory(target))
                for name in left+right:
                    old,new=source/name,target/name
                    for parent in reversed(new.parents):
                        if parent.is_relative_to(target) and parent!=target:
                            wp01.checked(parent,missing=True).mkdir(exist_ok=True)
                            stack.enter_context(api.directory(parent))
                    wp01.checked(new,missing=True)
                    if name in right:
                        with wp01.trusted_tool("python",sys.executable) as exe:
                            args=("-E","-B",str(Path(__file__).absolute()),"--backup",str(runtime),str(old),str(new))
                            state,code,_=inspector.run_in_windows_job(exe,args,10,cwd=target)
                            if state!="ok" or code!=0:
                                raise ValueError("SQLite snapshot failed")
                    else:
                        with old.open("rb") as reader,new.open("xb") as writer:
                            while block:=reader.read(1024*1024):
                                writer.write(block)
                    if old.samefile(new):
                        raise ValueError("shared workspace object")
            inventory=tree(target)
            expected=set(before)|({".git"} if kind=="git" else set())
            if set(inventory["files"])!=expected:
                raise ValueError("unexpected workspace contents")
            for name,identity in before.items():
                if file_object(source/name)!=identity:
                    raise ValueError("source changed")
                copy=inventory["files"][name]
                if (copy["volume"],copy["id"])==(identity["volume"],identity["id"]):
                    raise ValueError("shared workspace file")
                if name not in {p.as_posix() for p in right} and copy["sha256"]!=identity["sha256"]:
                    raise ValueError("workspace contents changed")
        evidence={"tree":inventory,"source_files":before,"head":head}
        with wp01.transaction(db):
            if admission_reason(db,task_id,int(clock())):
                raise ValueError("admission changed during workspace creation")
            db.execute("UPDATE workspaces SET status='ready',manifest=? WHERE workspace_id=?",
                       (json.dumps(evidence,sort_keys=True),ident))
            wp01.record(db,"workspace_ready",project,task_id,workspace_id=ident,source_unchanged=True)
        return {"allowed":True,"workspace_id":ident,"status":"ready"}
    except (OSError,ValueError,TypeError,sqlite3.Error,configparser.Error):
        with wp01.transaction(db):
            db.execute("UPDATE workspaces SET status='failed' WHERE workspace_id=?",(ident,))
            wp01.record(db,"workspace_failed",project,task_id,workspace_id=ident,reason="workspace_safety_check")
        return {"allowed":False,"workspace_id":ident,"reason":"workspace_safety_check"}


def protect(db, ident):
    with wp01.transaction(db):
        changed=db.execute("UPDATE workspaces SET status='review' WHERE workspace_id=? AND status='ready'",(ident,))
        if not changed.rowcount:
            return {"allowed":False,"reason":"workspace_not_ready"}
        wp01.record(db,"workspace_review",workspace_id=ident)
    return {"status":"review"}


def clean(db, ident, git_path=None):
    target=workspace_root(wp01.RUNTIME,ident)
    with wp01.transaction(db):
        row=db.execute("SELECT w.*,p.path FROM workspaces w JOIN projects p ON p.project_id=w.source_project "
                       "WHERE workspace_id=?",(ident,)).fetchone()
        if not row or row["status"]!="ready":
            wp01.record(db,"workspace_cleanup_refused",reason="not_registered_or_pending_review")
            return {"allowed":False,"reason":"not_registered_or_pending_review"}
        evidence=json.loads(row["manifest"])
        db.execute("UPDATE workspaces SET status='cleaning' WHERE workspace_id=?",(ident,))
    result="removed"
    try:
        api=inspector.WindowsPublisher()
        with api.directory(wp01.checked(target.parent)):
            if tree(target)!=evidence["tree"]:
                raise ValueError("workspace contents or object identity changed")
            source=project_root(wp01.RUNTIME,row["path"])
            if boundary_check(source,target):
                raise ValueError("repository boundary violated")
            if any(file_object(source/n)!=v for n,v in evidence["source_files"].items()):
                raise ValueError("source changed")
            if row["kind"]=="git":
                with wp01.trusted_tool("git",git_path) as git:
                    before=validate_git(git,source,[Path(n) for n in evidence["source_files"]])
                    if before!=evidence["head"]:
                        raise ValueError("source HEAD changed")
                    verified_git(git,source,"worktree","remove",str(target))
            else:
                # Exact registered objects only. No recursive delete.
                with api.directory(target):
                    for name,expected in evidence["tree"]["files"].items():
                        path=target/name
                        if file_object(path)!=expected:
                            raise ValueError("workspace object changed since verification")
                        path.unlink()
                    for name,volume,inode in sorted(evidence["tree"]["directories"],key=lambda item:len(Path(item[0]).parts),reverse=True):
                        directory=wp01.checked(target/name)
                        stat=directory.stat()
                        if (stat.st_dev,stat.st_ino)!=(volume,inode):
                            raise ValueError("directory object changed")
                        directory.rmdir()
                stat=wp01.checked(target).stat()
                if [stat.st_dev,stat.st_ino]!=evidence["tree"]["identity"]:
                    raise ValueError("workspace object changed")
                target.rmdir()
    except (OSError,ValueError,TypeError,configparser.Error):
        result="review"
    with wp01.transaction(db):
        db.execute("UPDATE workspaces SET status=? WHERE workspace_id=?",(result,ident))
        wp01.record(db,"workspace_cleanup",row["source_project"],row["task_id"],workspace_id=ident,status=result)
    return {"allowed":result=="removed","status":result}


if __name__=="__main__":
    if len(sys.argv)!=5 or sys.argv[1]!="--backup":
        raise SystemExit(2)
    try:
        backup(Path(sys.argv[3]),Path(sys.argv[4]))
    except (ValueError,OSError,sqlite3.Error):
        raise SystemExit(2)
