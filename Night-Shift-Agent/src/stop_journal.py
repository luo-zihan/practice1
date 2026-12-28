"""Local stop receipts for the supervised fictional runtime."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import time
from uuid import uuid4

import inspector
import wp01

FIELDS={"event_id","run_id","task_id","generation","worker_id","reason",
        "detected_ns","saved_ns","cancel_at","cancel_result","stopped","job","exit_code","needs_reconciliation"}


def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode("ascii")


def recorded(current,reason,detected,counts,code):
    if counts is None or counts.get("active")!=0 or type(code) is not int:
        raise ValueError("stop confirmation unavailable")
    return {
        "event_id":uuid4().hex,"run_id":current["run_id"],"task_id":current["task_id"],
        "generation":current["generation"],"worker_id":current["worker_id"],"reason":reason,
        "detected_ns":detected,"saved_ns":time.time_ns(),"cancel_at":current["cancel_at"],
        "cancel_result":current["cancel_result"],"stopped":True,
        "job":{"active":0,"total":counts["total"]},"exit_code":code,"needs_reconciliation":True,
    }


def path_for(runtime,run_id):
    if not isinstance(run_id,str) or not re.fullmatch(r"[a-f0-9]{32}",run_id):
        raise ValueError("invalid stop receipt identity")
    root=wp01.checked(runtime)
    directory=root/"stop-journal"
    return directory,directory/(run_id+".json")


def publish(runtime,value):
    directory,final=path_for(runtime,value["run_id"])
    api=inspector.WindowsPublisher()
    with api.directory(runtime):
        wp01.checked(directory,missing=True).mkdir(exist_ok=True)
        with api.directory(wp01.checked(directory)):
            wp01.checked(final,missing=True)
            if os.path.lexists(final):
                raise ValueError("stop receipt exists")
            temp=directory/("pending-"+uuid4().hex)
            envelope=canonical({"receipt":value,"sha256":hashlib.sha256(canonical(value)).hexdigest()})
            try:
                with temp.open("xb") as f:
                    f.write(envelope)
                    f.flush()
                    os.fsync(f.fileno())
                with api.hold(temp,0x80000000,1,3):
                    if temp.read_bytes()!=envelope:
                        raise ValueError("stop receipt failed publication integrity check")
                # Windows rename refuses an existing target. The containing
                # directory is pinned; same-account tamper isolation is out of scope.
                temp.rename(final)
            finally:
                if os.path.lexists(temp) and not inspector.reparse(temp) and temp.stat().st_nlink==1:
                    temp.unlink()


def read(runtime,current):
    directory,path=path_for(runtime,current["run_id"])
    if not os.path.lexists(directory):
        return None
    api=inspector.WindowsPublisher()
    with api.directory(runtime),api.directory(wp01.checked(directory)):
        wp01.checked(path,missing=True)
        if not os.path.lexists(path):
            return None
        with api.hold(path,0x80000000,1,3):
            with path.open("rb") as f:
                raw=f.read(8193)
    if len(raw)>8192:
        raise ValueError("oversize stop receipt")
    try:
        envelope=json.loads(raw)
    except (ValueError,RecursionError) as exc:
        raise ValueError("invalid stop receipt encoding") from exc
    if not isinstance(envelope,dict) or set(envelope)!={"receipt","sha256"}:
        raise ValueError("invalid receipt envelope")
    value=envelope["receipt"]
    if (not isinstance(value,dict) or set(value)!=FIELDS or not isinstance(envelope["sha256"],str)
            or not re.fullmatch(r"[a-f0-9]{64}",envelope["sha256"])
            or not hmac.compare_digest(envelope["sha256"],hashlib.sha256(canonical(value)).hexdigest())):
        raise ValueError("stop receipt integrity mismatch")
    if any(value[k]!=current[k] for k in ("run_id","task_id","worker_id","generation")):
        raise ValueError("stop receipt execution identity mismatch")
    job=value["job"]
    if (not re.fullmatch(r"[a-f0-9]{32}",str(value["event_id"])) or value["stopped"] is not True
            or value["needs_reconciliation"] is not True or not isinstance(job,dict)
            or set(job)!={"active","total"} or type(job["active"]) is not int or job["active"]!=0
            or type(job["total"]) is not int or job["total"]<0
            or type(value["exit_code"]) is not int
            or type(value["detected_ns"]) is not int or type(value["saved_ns"]) is not int
            or not 0<value["detected_ns"]<=value["saved_ns"]
            or value["cancel_result"] not in {"none","pending","honored","too_late","unconfirmed"}
            or (value["cancel_at"] is not None and type(value["cancel_at"]) is not int)
            or not isinstance(value["reason"],str) or len(value["reason"])>80):
        raise ValueError("invalid stop proof contents")
    return value
