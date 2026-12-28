"""NSA-IQA-07 (WP02-R05): isolation evidence for one QA run -> isolation_evidence.json.

Observes, never acts. It does not execute, signal or terminate any observed process, reads no
process environment or command line, touches no IDE setting, needs no privilege and never runs
Git. Verdicts:
  CLEAN          sampling worked throughout, no IDE workspace covers the QA root, and no
                 external git.exe was observed
  CONTAMINATED   an IDE workspace covers the QA root, or an external git.exe was observed
  NOT_VERIFIED   no contamination observed, but some required information could not be obtained
Polling cannot guarantee that every short-lived process is seen; CLEAN means "none observed".
"""
import ctypes
import ctypes.wintypes as W
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.parse import unquote, urlparse
from uuid import uuid4

SCHEMA = "nsa.isolation_evidence/1"
WATCHED = ("git.exe", "code.exe", "codex.exe")
LIMITATIONS = (
    "Polling (Toolhelp32 snapshots) can miss processes that start and end between two samples.",
    "PIDs are reused by Windows; identity is (pid, creation time). When the creation time cannot be read, "
    "ancestry is followed by pid only and may be wrong.",
    "Process command lines, working directories and environments are deliberately not read, so an external "
    "git.exe cannot be proven to touch the QA root; any external git.exe during the run is treated as contamination.",
    "Only VS Code workspaces recorded in %APPDATA%\\Code\\User\\workspaceStorage are checked; other IDEs are not.",
)


class PROCESSENTRY32W(ctypes.Structure):
    _fields_ = [("dwSize", W.DWORD), ("cntUsage", W.DWORD), ("th32ProcessID", W.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", W.DWORD), ("cntThreads", W.DWORD),
                ("th32ParentProcessID", W.DWORD), ("pcPriClassBase", ctypes.c_long), ("dwFlags", W.DWORD),
                ("szExeFile", ctypes.c_wchar * 260)]


def _created(kernel, pid):
    handle = kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        return None
    try:
        c, e, k, u = W.FILETIME(), W.FILETIME(), W.FILETIME(), W.FILETIME()
        if not kernel.GetProcessTimes(handle, ctypes.byref(c), ctypes.byref(e), ctypes.byref(k), ctypes.byref(u)):
            return None
        return (c.dwHighDateTime << 32) | c.dwLowDateTime
    finally:
        kernel.CloseHandle(handle)


def snapshot():
    """{pid: {"ppid", "exe", "created"}} for all processes; creation time only for watched names."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateToolhelp32Snapshot.restype = W.HANDLE
    kernel.OpenProcess.restype = W.HANDLE
    snap = kernel.CreateToolhelp32Snapshot(2, 0)
    if snap in (None, W.HANDLE(-1).value):
        raise OSError("process snapshot unavailable")
    table, entry = {}, PROCESSENTRY32W()
    entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
    try:
        ok = kernel.Process32FirstW(snap, ctypes.byref(entry))
        while ok:
            table[entry.th32ProcessID] = {"ppid": entry.th32ParentProcessID, "exe": entry.szExeFile, "created": None}
            ok = kernel.Process32NextW(snap, ctypes.byref(entry))
    finally:
        kernel.CloseHandle(snap)
    for pid, row in table.items():
        if row["exe"].lower() in WATCHED or pid == os.getpid():
            row["created"] = _created(kernel, pid)
    return table


def chain(table, pid, depth=8):
    """Ancestry [(pid, exe)] from pid upward. Stops at a loop, an unknown pid, or a parent whose
    creation time is later than its child's (that parent pid was reused)."""
    out, seen = [], set()
    while pid in table and pid not in seen and len(out) < depth:
        seen.add(pid)
        row = table[pid]
        out.append({"pid": pid, "exe": row["exe"]})
        parent = table.get(row["ppid"])
        if parent and parent["created"] and row["created"] and parent["created"] > row["created"]:
            out.append({"pid": row["ppid"], "exe": None, "note": "parent pid reused"})
            break
        pid = row["ppid"]
    return out


def is_descendant(table, pid, root_pid):
    # A "parent pid reused" marker is not an ancestor: counting it would hide an external process.
    return any(link["pid"] == root_pid and "note" not in link for link in chain(table, pid, depth=64)[1:])


def _norm(path):
    return os.path.normcase(os.path.realpath(str(path)))


def ide_workspaces(storage=None):
    """VS Code workspace folders (read-only). Returns (entries, problems)."""
    storage = Path(storage or Path(os.environ.get("APPDATA", "")) / "Code" / "User" / "workspaceStorage")
    entries, problems = [], []
    if not storage.is_dir():
        return entries, [f"VS Code workspace storage not found: {storage}"]
    for item in storage.glob("*/workspace.json"):
        try:
            data = json.loads(item.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            problems.append(f"unreadable {item.parent.name}: {type(exc).__name__}")
            continue
        when = datetime.fromtimestamp(item.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")
        if "folder" in data:
            entries.append({"folder": unquote(urlparse(data["folder"]).path).lstrip("/"), "last_written_utc": when})
        else:
            problems.append(f"multi-root or unknown workspace not resolved: {item.parent.name}")
    return entries, problems


def covers(folder, qa_root):
    f, q = _norm(folder), _norm(qa_root)
    return q == f or q.startswith(f.rstrip(os.sep) + os.sep)


def fixture_inventory(qa_root):
    """Every .git directory under qa_root: path, file count, bytes, reparse points. Contents are not read."""
    found = []
    for current, folders, _ in os.walk(qa_root, followlinks=False):
        if ".git" in folders:
            git = Path(current) / ".git"
            files = size = reparse = 0
            for sub, dirs, names in os.walk(git, followlinks=False):
                for name in dirs + names:
                    if os.lstat(Path(sub) / name).st_file_attributes & 0x400:
                        reparse += 1
                for name in names:
                    files += 1
                    size += os.lstat(Path(sub) / name).st_size
            found.append({"path": str(git), "files": files, "bytes": size, "reparse_points": reparse})
            folders.remove(".git")
    return found


def verdict(evidence):
    if evidence["contamination_events"]:
        return "CONTAMINATED"
    if evidence["not_verified"] or not evidence["sampling"]["samples"]:
        return "NOT_VERIFIED"
    return "CLEAN"


def observe(command, qa_root, interval=0.05, storage=None):
    """Run `command` (no shell) while sampling; return (evidence dict, child exit code)."""
    evidence = {"schema": SCHEMA, "qa_run_id": uuid4().hex, "qa_root": _norm(qa_root),
                "limitations": list(LIMITATIONS), "not_verified": [], "contamination_events": []}
    workspaces, problems = ide_workspaces(storage)
    evidence["not_verified"] += problems
    evidence["ide_workspaces"] = [dict(w, covers_qa_root=covers(w["folder"], qa_root)) for w in workspaces]
    for w in evidence["ide_workspaces"]:
        if w["covers_qa_root"]:
            evidence["contamination_events"].append({"kind": "ide_workspace_covers_qa_root", "folder": w["folder"]})
    try:
        evidence["fixture_inventory_before"] = fixture_inventory(qa_root)
    except OSError as exc:
        evidence["not_verified"].append(f"fixture inventory before: {type(exc).__name__}")
    watched = lambda table: [{"pid": p, "exe": r["exe"], "created": r["created"], "chain": chain(table, p)}
                             for p, r in table.items() if r["exe"].lower() in WATCHED]
    try:
        evidence["pre_snapshot"] = watched(snapshot())
    except OSError as exc:
        evidence["not_verified"].append(f"pre snapshot: {exc}")
    evidence["started_utc"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    child = subprocess.Popen(command)
    samples, errors, gaps, seen, last = 0, 0, [], {}, None
    while True:
        done = child.poll() is not None
        now = time.monotonic()
        if last is not None:
            gaps.append(now - last)
        last = now
        try:
            table = snapshot()
            samples += 1
            for pid, row in table.items():
                if row["exe"].lower() == "git.exe" and pid != child.pid and not is_descendant(table, pid, child.pid):
                    key = (pid, row["created"])
                    if key not in seen:
                        seen[key] = {"kind": "external_git_process", "pid": pid, "created": row["created"],
                                     "chain": chain(table, pid), "first_seen_monotonic": round(now, 4)}
        except OSError:
            errors += 1
        if done:
            break
        time.sleep(interval)
    code = child.wait()
    evidence["ended_utc"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    evidence["child_exit_code"] = code
    evidence["contamination_events"] += list(seen.values())
    evidence["sampling"] = {"interval_seconds": interval, "samples": samples, "failed_samples": errors,
                            "max_gap_seconds": round(max(gaps), 4) if gaps else None}
    if errors:
        evidence["not_verified"].append(f"{errors} process samples failed")
    try:
        evidence["post_snapshot"] = watched(snapshot())
    except OSError as exc:
        evidence["not_verified"].append(f"post snapshot: {exc}")
    try:
        evidence["fixture_inventory_after"] = fixture_inventory(qa_root)
    except OSError as exc:
        evidence["not_verified"].append(f"fixture inventory after: {type(exc).__name__}")
    evidence["verdict"] = verdict(evidence)
    return evidence, code
