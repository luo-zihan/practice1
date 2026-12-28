"""Standalone, read-only Windows environment inspection."""
import ctypes
from ctypes import wintypes
from collections import Counter
from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
import importlib
import hashlib
import hmac
from importlib import metadata
import json
import os
from pathlib import Path
import platform
import re
import shutil
import sys
import subprocess
import threading
import time
from uuid import UUID, uuid4

VERSION = "1.0.2"
ROOT = Path(__file__).absolute().parents[1] / "runtime"
STATUSES = ("PASS", "BLOCKED", "FAIL", "NOT VERIFIED", "NOT APPLICABLE")
TITLES = ("Windows and hardware", "Python", "Conda", "Optional packages",
          "Codex CLI", "Codex execution and sandbox", "Git and Worktree", "SQLite",
          "Task Scheduler", "Power and sleep", "Workspace and permissions",
          "Local network", "Quota capability", "Privacy and security")
MODULES = ("os", "sys", "pathlib", "subprocess", "sqlite3", "json", "hashlib",
           "logging", "datetime", "platform", "shutil", "unittest")
PACKAGES = ("pandas", "numpy", "matplotlib", "pytest", "streamlit", "tensorflow", "psutil")
COMMANDS = {
    "conda_version": ("conda", "--version"),
    "codex_version": ("codex", "--version"),
    "codex_help": ("codex", "--help"),
    "exec_help": ("codex", "exec", "--help"),
    "server_help": ("codex", "app-server", "--help"),
    "git_version": ("git", "--version"),
    "git_worktree": ("git", "worktree", "-h"),
    "git_repo": ("git", "rev-parse", "--is-inside-work-tree"),
}


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def local_home():
    try:
        return Path.home()
    except (RuntimeError, OSError):
        return None


def anonymous_path(value):
    path = Path(value)
    home = local_home()
    # Keep only known public structural components.
    known = {"documents", "night shift agent", "nsa-env-01", "reports",
             "python.exe", "python", "git.exe", "git", "conda.exe", "conda",
             "codex.exe", "codex.cmd", "codex"}
    try:
        if home is None:
            raise ValueError("home unavailable")
        parts = path.relative_to(home).parts
        prefix = "<USERPROFILE>"
    except ValueError:
        parts = path.parts[1:] if path.anchor else path.parts
        prefix = "<PATH>"
    return "/".join([prefix, *(p.lower() if p.lower() in known else "<REDACTED>" for p in parts)])


def scrub(value):
    if isinstance(value, dict):
        return {key: scrub(item) for key, item in value.items()}
    if isinstance(value, list):
        return [scrub(item) for item in value]
    if isinstance(value, str):
        # Redact the whole assigned value, including whitespace inside quotes.
        value = re.sub(
            r"""(?ix)\b(?:password|api[_ -]?key|token)\s*[:=]\s*(?:"[^"\r\n]*(?:"|$)|'[^'\r\n]*(?:'|$)|[^\s,;]+)""",
            "<REDACTED>", value)
        value = re.sub(r"(?i)\b(?:sk-[\w-]+|bearer\s+[^\s,;]+)", "<REDACTED>", value)
        value = re.sub(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}", "<EMAIL>", value)
        location = local_home()
        for home in ({str(location), location.as_posix()} if location is not None else ()):
            value = re.sub(re.escape(home) + r"(?=$|[\\/])", "<USERPROFILE>", value, flags=re.I)
        value = re.sub(
            r"""(?i)(?:[a-z]:)?[\\/]+(?:users|documents and settings)[\\/]+[^\\/\r\n"'<>|,;]+""",
            "<USERPROFILE>", value)
    return value


@contextmanager
def approved_tool(name):
    """Hold the configured executable against replacement from hashing to process exit."""
    config = ROOT / "tool_trust.json"
    api = WindowsPublisher()
    with api.directory(ROOT):
        try:
            with api.hold(config, 0x80000000, 1, 3):
                with config.open("rb") as stream:
                    payload = stream.read(32769)
        except FileNotFoundError as exc:
            raise LookupError("No local approval configuration") from exc
    if len(payload) > 32768:
        raise ValueError("Trust configuration exceeds the maximum size")
    document = json.loads(payload.decode("utf-8-sig"))
    if not isinstance(document, dict) or document.get("version") != 1 or not isinstance(document.get("tools"), dict):
        raise ValueError("Invalid trust configuration")
    entry = document["tools"].get(name)
    if not isinstance(entry, dict):
        raise LookupError("No approved executable")
    if (not isinstance(entry.get("path"), str) or not isinstance(entry.get("source"), str)
            or not entry["source"].strip() or not isinstance(entry.get("sha256"), str)
            or not re.fullmatch(r"[0-9a-fA-F]{64}", entry["sha256"])):
        raise ValueError("Invalid approval entry")
    path = Path(entry["path"])
    if (str(path) != entry["path"] or not re.fullmatch(r"[A-Za-z]:\\", path.anchor)
            or path.name.casefold() != f"{name}.exe"
            or any(bit in (".", "..") or bit.rstrip(" .") != bit or ":" in bit for bit in path.parts[1:])):
        raise ValueError("Invalid approved executable path")
    api.check_volume(path.anchor)
    if any(reparse(parent) for parent in path.parents):
        raise ValueError("Approved path contains a reparse point")
    # Some signed distributions share one executable image between two install paths.
    # The read-only sharing reservation protects that file object across its aliases.
    with api.directory(path.parent), api.hold(path, 0x80000000, 1, 3, allow_hardlinks=True):
        with path.open("rb") as stream:
            digest = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        if not hmac.compare_digest(digest.hexdigest(), entry["sha256"].lower()):
            raise ValueError("Approved executable digest changed")
        yield path


def repository_markers(path):
    """Repository markers (.git) at path or any ancestor, found without starting Git.

    An entry that cannot be examined is reported as present (fail closed).
    """
    path = Path(path)
    found = []
    for item in (path, *path.parents):
        marker = item / ".git"
        try:
            os.lstat(marker)
        except FileNotFoundError:
            continue
        except OSError:
            found.append((str(marker), "marker_unverifiable"))
            continue
        found.append((str(marker), "marker_present"))
    return found


def run_command(key):
    name, *arguments = COMMANDS[key]
    extra_env = None
    if key == "git_repo":
        # NSA-IQA-01: repository probe. The filesystem answers first; Git is started
        # only when no marker exists, and then only for ROOT itself (bounded).
        try:
            markers = repository_markers(ROOT)
        except (OSError, ValueError):
            return {"state": "source not verified", "tool": name}, ""
        if markers:
            return {"state": "ok", "tool": name, "exit_code": 0, "source": "repository marker"}, "true\n"
        if ROOT.parent == ROOT:
            return {"state": "source not verified", "tool": name}, ""
        arguments = ["-C", str(ROOT), *arguments]
        extra_env = {"GIT_CEILING_DIRECTORIES": str(ROOT.parent), "GIT_DISCOVERY_ACROSS_FILESYSTEM": "0"}
    try:
        with approved_tool(name) as executable:
            if name == "git" and extra_env is None:
                # Tool version/capability query, kept apart from repository probes.
                extra_env = {"GIT_CEILING_DIRECTORIES": str(executable.parent.parent),
                             "GIT_DISCOVERY_ACROSS_FILESYSTEM": "0"}
            status, code, data = run_in_windows_job(executable, arguments, timeout=8, extra_env=extra_env)
    except (LookupError, ValueError):
        return {"state": "source not verified", "tool": name}, ""
    except FileNotFoundError:
        return {"state": "missing", "tool": name}, ""
    except PermissionError:
        return {"state": "permission denied", "tool": name}, ""
    except OSError:
        return {"state": "process control unavailable", "tool": name}, ""
    evidence = {"state": status, "tool": name}
    if code is not None:
        evidence["exit_code"] = code
    if status not in {"ok", "nonzero exit"}:
        return evidence, ""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return evidence, data.decode("utf-16", "replace")
    return evidence, data.decode("utf-8-sig", "replace")


# G3B-DEF-01: variables that can redirect Git to another repository, index,
# object store or configuration. The child environment is built from an
# allow-list, so none is inherited; the check below keeps it that way.
GIT_TARGET_VARIABLES = frozenset((
    "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_NAMESPACE",
    "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_CONFIG_SYSTEM",
    "GIT_EXEC_PATH", "GIT_TEMPLATE_DIR", "GIT_REPLACE_REF_BASE", "GIT_GRAFT_FILE",
    "GIT_SHALLOW_FILE", "GIT_PREFIX", "GIT_IMPLICIT_WORK_TREE", "HOME", "XDG_CONFIG_HOME"))
EXTRA_ENV_KEYS = frozenset(("GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM",
                            "GIT_NO_REPLACE_OBJECTS", "GIT_ATTR_NOSYSTEM"))


def child_environment(system_directory, extra_env=None):
    """Single construction point for every bounded child process environment."""
    env = {key: os.environ[key] for key in ("TEMP", "TMP", "USERPROFILE",
           "APPDATA", "LOCALAPPDATA", "ProgramData") if key in os.environ}
    windows = str(Path(system_directory).parent)
    env.update(SystemRoot=windows, WINDIR=windows, PATH=system_directory, GIT_OPTIONAL_LOCKS="0",
               GIT_TERMINAL_PROMPT="0", GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL="NUL",
               CONDA_NO_PLUGINS="true", CONDA_OFFLINE="true", CONDA_REPORT_ERRORS="false",
               PYTHONDONTWRITEBYTECODE="1")
    if extra_env:
        if (not isinstance(extra_env, dict) or not set(extra_env) <= EXTRA_ENV_KEYS
                or not all(isinstance(v, str) and v and "\x00" not in v for v in extra_env.values())):
            raise ValueError("unsupported child environment override")
        env.update(extra_env)
    if any(key.upper() in GIT_TARGET_VARIABLES or key.upper().startswith(("GIT_CONFIG_KEY_", "GIT_CONFIG_VALUE_"))
           for key in env):
        raise ValueError("Git target variable in child environment")
    return env


def run_in_windows_job(executable, arguments, timeout, cwd=None, extra_env=None):
    """Start suspended, assign to a kill-on-close job, then resume."""
    import _winapi
    import msvcrt

    class BasicLimits(ctypes.Structure):
        _fields_ = [("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64),
                    ("flags", wintypes.DWORD), ("min_working_set", ctypes.c_size_t),
                    ("max_working_set", ctypes.c_size_t), ("active", wintypes.DWORD),
                    ("affinity", ctypes.c_size_t), ("priority", wintypes.DWORD),
                    ("schedule", wintypes.DWORD)]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [("basic", BasicLimits), ("io", ctypes.c_uint64 * 6),
                    ("memory", ctypes.c_size_t * 4)]

    kernel = ctypes.WinDLL("kernel32.dll", use_last_error=True, winmode=0x800)
    kernel.CreateJobObjectW.argtypes = (ctypes.c_void_p, wintypes.LPCWSTR)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.SetInformationJobObject.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
    kernel.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
    kernel.TerminateJobObject.argtypes = (wintypes.HANDLE, wintypes.UINT)
    kernel.ResumeThread.argtypes = (wintypes.HANDLE,)
    kernel.ResumeThread.restype = wintypes.DWORD
    kernel.GetSystemDirectoryW.argtypes = (wintypes.LPWSTR, wintypes.UINT)
    kernel.GetSystemDirectoryW.restype = wintypes.UINT
    system = ctypes.create_unicode_buffer(32768)
    if not 0 < kernel.GetSystemDirectoryW(system, len(system)) < len(system):
        raise OSError("Windows system directory unavailable")

    with ExitStack() as stack:
        job = kernel.CreateJobObjectW(None, None)
        if not job:
            raise ctypes.WinError(ctypes.get_last_error())
        job_guard = stack.enter_context(ExitStack())
        job_guard.callback(_winapi.CloseHandle, job)
        limits = ExtendedLimits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, no breakaway.
        if not kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            raise ctypes.WinError(ctypes.get_last_error())
        reader, writer = _winapi.CreatePipe(None, 0)
        writer_guard = stack.enter_context(ExitStack())
        writer_guard.callback(_winapi.CloseHandle, writer)
        stream = stack.enter_context(os.fdopen(msvcrt.open_osfhandle(reader, os.O_RDONLY | os.O_BINARY), "rb"))
        os.set_handle_inheritable(writer, True)
        with open(os.devnull, "rb") as stdin:
            input_handle = msvcrt.get_osfhandle(stdin.fileno())
            os.set_handle_inheritable(input_handle, True)
            info = subprocess.STARTUPINFO(dwFlags=subprocess.STARTF_USESTDHANDLES,
                                          hStdInput=input_handle, hStdOutput=writer, hStdError=writer)
            info.lpAttributeList = {"handle_list": [input_handle, writer]}
            env = child_environment(system.value, extra_env)
            process, thread, _, _ = _winapi.CreateProcess(
                str(executable), subprocess.list2cmdline([str(executable), *arguments]),
                None, None, True, 0x08000004, env, str(cwd or executable.parent), info)
        stack.callback(_winapi.CloseHandle, process)
        stack.callback(_winapi.CloseHandle, thread)
        if not kernel.AssignProcessToJobObject(job, process):
            _winapi.TerminateProcess(process, 1)  # The primary thread has never run.
            _winapi.WaitForSingleObject(process, 5000)
            return "process control unavailable", None, b""

        # A reader drains the bounded output while the process runs. Stop at the cap;
        # the main thread terminates the entire job on any limit or elapsed timeout.
        data = bytearray()
        overflow = threading.Event()
        def capture():
            try:
                while len(data) < 256 * 1024:
                    chunk = stream.read1(8192)
                    if not chunk:
                        return
                    data.extend(chunk)
                overflow.set()
            except OSError:
                overflow.set()

        # Remove the parent's copy before waiting for EOF.
        writer_guard.close()
        capture_thread = threading.Thread(target=capture, daemon=True)
        capture_thread.start()
        try:
            if kernel.ResumeThread(thread) == 0xFFFFFFFF:
                raise ctypes.WinError(ctypes.get_last_error())
            deadline = time.monotonic() + timeout
            while True:
                if overflow.is_set():
                    return "output limit exceeded", None, b""
                if time.monotonic() >= deadline:
                    return "timeout", None, b""
                if _winapi.WaitForSingleObject(process, 30) == 0:
                    code = _winapi.GetExitCodeProcess(process)
                    break
        finally:
            kernel.TerminateJobObject(job, 1)
            job_guard.close()
            capture_thread.join(5)
        if capture_thread.is_alive() or overflow.is_set():
            return "output limit exceeded", None, b""
        return ("ok" if code == 0 else "nonzero exit"), code, bytes(data)


def parse_version(output, prefix):
    match = re.search(r"(?im)^" + re.escape(prefix) + r"[ \t]+(\d+\.\d+(?:\.\d+)?)\b", output)
    return match[1] if match else None


def version_probe(key, prefix):
    evidence, output = run_command(key)
    evidence["version"] = parse_version(output, prefix) if evidence["state"] == "ok" else None
    if evidence["state"] == "ok" and not evidence["version"]:
        evidence["state"] = "unparseable output"
    return evidence


def outcome(complete, evidence, summary, limitation="", status=None):
    return status or ("PASS" if complete else "NOT VERIFIED"), evidence, summary, limitation


def windows_system():
    disk = shutil.disk_usage(ROOT)
    architecture = os.environ.get("PROCESSOR_ARCHITEW6432") or os.environ.get("PROCESSOR_ARCHITECTURE")
    data = {"os": "Windows" if os.name == "nt" else sys.platform,
            "architecture": architecture if architecture in {"AMD64", "ARM64", "x86", "IA64", "ARM"} else None,
            "logical_cpus": os.cpu_count(), "disk_total_bytes": disk.total,
            "disk_free_bytes": disk.free}
    if os.name != "nt":
        return outcome(False, data, "Windows host required", status="NOT APPLICABLE")
    version = sys.getwindowsversion()
    data["os_version"] = f"{version.major}.{version.minor}.{version.build}"
    # MEMORYSTATUSEX has two DWORDs followed by seven DWORDLONGs.
    class MemoryStatus(ctypes.Structure):
        _fields_ = [("length", wintypes.DWORD), ("load", wintypes.DWORD),
                    ("total", ctypes.c_uint64), ("available", ctypes.c_uint64),
                    ("remaining_fields", ctypes.c_uint64 * 5)]

    memory = MemoryStatus()
    memory.length = ctypes.sizeof(memory)
    if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory)):
        data.update(ram_total_bytes=memory.total, ram_available_bytes=memory.available)
    return outcome(bool(data.get("ram_total_bytes") and data["logical_cpus"] and
                        data["architecture"]), data, "System and hardware inventory")


def python_runtime():
    modules = {}
    for name in MODULES:
        try:
            importlib.import_module(name)
            modules[name] = True
        except (ImportError, OSError):
            modules[name] = False
    complete = sys.version_info >= (3, 9) and all(modules.values())
    return outcome(complete, {"version": platform.python_version(),
                             "executable": anonymous_path(sys.executable),
                             "running": True, "stdlib": modules},
                   "Python runtime inventory", status="FAIL" if not complete else None)


def conda():
    version = version_probe("conda_version", "conda")
    data = {"conda": version, "current_python_prefix": anonymous_path(sys.prefix),
            "current_python_is_conda": (Path(sys.prefix) / "conda-meta").is_dir(),
            "environment_listing": "NOT VERIFIED"}
    if version["state"] == "missing":
        return outcome(False, data, "Conda executable not found", status="NOT APPLICABLE")
    return outcome(False, data, "Current Python environment and Conda version inventory",
                   "Full listing is withheld because Conda can clean its environment registry.")


def packages():
    data = {}
    for name in PACKAGES:
        try:
            version = metadata.version(name)
        except metadata.PackageNotFoundError:
            data[name] = {"state": "missing"}
        else:
            normalized = re.fullmatch(r"\d+(?:\.\d+)*(?:(?:a|b|rc|\.post|\.dev)\d+)*(?:\+[a-zA-Z0-9.-]+)?", version or "")
            data[name] = {"state": "installed", "version": version.split("+")[0] if normalized else None}
    return outcome(all(item["state"] == "missing" or item["version"] for item in data.values()),
                   data, "Distribution metadata only", "Optional packages are not runtime dependencies.")


def codex_cli():
    version = version_probe("codex_version", "codex-cli")
    help_info, output = run_command("codex_help")
    usage = bool(re.search(r"(?im)^\s*usage:\s+codex\b", output)) if help_info["state"] == "ok" else None
    return outcome(bool(version["version"] and usage), {"codex": version, "help": help_info,
                   "usage_recognized": usage}, "Codex CLI identification",
                   "CLI execution requires independently verified executable provenance and lifecycle control.")


def codex_capabilities():
    base, base_output = run_command("codex_help")
    execution, exec_output = run_command("exec_help")
    server, server_output = run_command("server_help")
    base_text = base_output.lower() if base["state"] == "ok" else ""
    exec_text = exec_output.lower() if execution["state"] == "ok" else ""
    server_text = server_output.lower() if server["state"] == "ok" else ""
    help_text = base_text + exec_text
    data = {"base_help": base, "exec_help": execution, "app_server_help": server,
            "noninteractive_exec": bool(re.search(r"(?m)^\s*usage:\s+codex exec\b", exec_text)),
            "structured_output": "--json" in exec_text,
            "read_only": "read-only" in help_text, "workspace_write": "workspace-write" in help_text,
            "approval_policy": "--ask-for-approval" in help_text,
            "app_server": bool(re.search(r"(?m)^\s*usage:\s+codex app-server\b", server_text)),
            "supervision_interface": "--output-last-message" in exec_text or "--json" in exec_text}
    if not exec_text:
        for key in ("noninteractive_exec", "structured_output", "supervision_interface"):
            data[key] = None
    if not help_text:
        for key in ("read_only", "workspace_write", "approval_policy"):
            data[key] = None
    if not server_text:
        data["app_server"] = None
    complete = all(v for v in data.values())
    return outcome(complete, data, "Codex CLI documented capabilities",
                   "Help text establishes advertised capabilities only. Sandbox enforcement and approval behavior are NOT VERIFIED.")


def git():
    version = version_probe("git_version", "git version")
    worktree, help_text = run_command("git_worktree")
    supported = (bool(re.search(r"(?im)^usage: git worktree\b", help_text))
                 if worktree.get("exit_code") in (0, 129) else None)
    repo, output = run_command("git_repo")
    inside = None
    if repo["state"] == "ok" and output.strip() in {"true", "false"}:
        inside = output.strip() == "true"
    elif repo.get("exit_code") == 128 and "not a git repository" in output.lower():
        inside = False
    status = "NOT APPLICABLE" if version["state"] == "missing" else None
    return outcome(bool(version["version"] and supported and inside is not None),
                   {"git": version, "worktree": worktree, "worktree_supported": supported,
                    "repository_probe": repo, "inside_worktree": inside},
                   "Git capability and repository inventory",
                   "Only pinned Git executables can run the fixed read-only probes.",
                   status=status)


def sqlite():
    import sqlite3
    from contextlib import closing

    data = {"version": sqlite3.sqlite_version}
    with closing(sqlite3.connect(":memory:", isolation_level=None)) as db:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("CREATE TABLE parent (id INTEGER PRIMARY KEY, name TEXT UNIQUE)")
        db.execute("CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent(id))")
        db.execute("BEGIN")
        db.execute("INSERT INTO parent VALUES (1, 'alpha')")
        data["create_read"] = db.execute("SELECT name FROM parent").fetchone() == ("alpha",)
        db.execute("UPDATE parent SET name = 'beta' WHERE id = 1")
        data["update"] = db.execute("SELECT name FROM parent").fetchone() == ("beta",)
        db.execute("INSERT INTO parent VALUES (2, 'delete')")
        db.execute("DELETE FROM parent WHERE id = 2")
        data["delete"] = db.execute("SELECT id FROM parent WHERE id = 2").fetchone() is None
        db.execute("COMMIT")
        data["commit"] = not db.in_transaction and db.execute("SELECT name FROM parent").fetchone() == ("beta",)
        db.execute("BEGIN")
        db.execute("DELETE FROM parent WHERE id = 1")
        db.execute("ROLLBACK")
        data["rollback"] = db.execute("SELECT id FROM parent").fetchone() == (1,)
        for label, sql in {
            "primary_key": "INSERT INTO parent VALUES (1, 'different')",
            "unique": "INSERT INTO parent VALUES (3, 'beta')",
            "foreign_key": "INSERT INTO child VALUES (1, 999)",
        }.items():
            try:
                db.execute(sql)
            except sqlite3.IntegrityError:
                data[label] = True
            else:
                data[label] = False
        data["integrity_check"] = db.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        data["foreign_key_check"] = db.execute("PRAGMA foreign_key_check").fetchall() == []
    return outcome(True, data, "SQLite in-memory self-check",
                   status="FAIL" if not all(data.values()) else None)


def scheduler():
    if os.name != "nt":
        return outcome(False, {}, "Windows Task Scheduler", status="NOT APPLICABLE")
    scm = ctypes.WinDLL("advapi32.dll", winmode=0x800)
    manager = scm.OpenSCManagerW
    manager.argtypes = (wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD)
    manager.restype = wintypes.HANDLE
    service = scm.OpenServiceW
    service.argtypes = (wintypes.HANDLE, wintypes.LPCWSTR, wintypes.DWORD)
    service.restype = wintypes.HANDLE
    query = scm.QueryServiceStatus
    query.argtypes = (wintypes.HANDLE, ctypes.c_void_p)
    query.restype = wintypes.BOOL
    close = scm.CloseServiceHandle
    close.argtypes = (wintypes.HANDLE,)
    state = None
    connection = manager(None, None, 1)  # SC_MANAGER_CONNECT
    if connection:
        try:
            handle = service(connection, "Schedule", 4)  # SERVICE_QUERY_STATUS
            if handle:
                try:
                    status = (wintypes.DWORD * 7)()
                    if query(handle, ctypes.byref(status)):
                        state = {1: "STOPPED", 2: "START_PENDING", 3: "STOP_PENDING",
                                 4: "RUNNING", 5: "CONTINUE_PENDING", 6: "PAUSE_PENDING",
                                 7: "PAUSED"}.get(status[1])
                finally:
                    close(handle)
        finally:
            close(connection)
    shell = ctypes.WinDLL("shell32.dll", winmode=0x800)
    elevated = shell.IsUserAnAdmin() != 0
    return outcome(state == "RUNNING" and not elevated,
                   {"service_state": state, "non_admin": not elevated,
                    "management_interface": "Windows Service Control Manager"},
                   "Task Scheduler and current token",
                   "Task creation and task execution permissions are NOT VERIFIED.",
                   status="FAIL" if state == "STOPPED" else None)


class PowerStatus(ctypes.Structure):
    _fields_ = [("ac", ctypes.c_ubyte), ("battery_flag", ctypes.c_ubyte),
                ("percent", ctypes.c_ubyte), ("reserved", ctypes.c_ubyte),
                ("seconds", wintypes.DWORD), ("full_seconds", wintypes.DWORD)]


def sleep_states(output):
    # The first section lists supported states on English, Traditional Chinese and Simplified Chinese Windows.
    sections = re.split(r"(?im)^.*(?:not available|無法使用|不支援|不可用|不支持).*[:：]\s*$", output, maxsplit=1)
    first_line = output.strip().splitlines()
    if len(sections) != 2 or not first_line:
        return None
    if not sections[0].strip():
        return []
    if not re.search(r"(?i)(?:available|可用|支援|支持).*[:：]\s*$", first_line[0]):
        return None
    states = sorted(set(re.findall(r"\bS[0-5]\b", sections[0])))
    other = {"hibernate": r"hibernate|休眠", "hybrid_sleep": r"hybrid sleep|混合式睡眠|混合睡眠",
             "fast_startup": r"fast startup|快速啟動|快速启动"}
    states.extend(label for label, pattern in other.items() if re.search(pattern, sections[0], re.I))
    return states or None


def power():
    if os.name != "nt":
        return outcome(False, {}, "Windows power information", status="NOT APPLICABLE")
    powrprof = ctypes.WinDLL("powrprof.dll", winmode=0x800)
    # Windows SDK SYSTEM_POWER_CAPABILITIES layout. The trailing DWORD array
    # covers battery reporting scales and five SYSTEM_POWER_STATE values.
    class Capabilities(ctypes.Structure):
        _fields_ = [("buttons_and_lid", ctypes.c_ubyte * 3),
                    ("system_s1_to_s5", ctypes.c_ubyte * 5),
                    ("hiberfile_to_max_throttle", ctypes.c_ubyte * 9),
                    ("hybrid_sleep", ctypes.c_ubyte), ("hiberboot", ctypes.c_ubyte),
                    ("wake_alarm", ctypes.c_ubyte), ("aoac", ctypes.c_ubyte),
                    ("remaining", ctypes.c_ubyte * 11), ("battery_and_wake", wintypes.DWORD * 11)]

    capabilities = Capabilities()
    get_capabilities = powrprof.GetPwrCapabilities
    get_capabilities.argtypes = (ctypes.POINTER(Capabilities),)
    get_capabilities.restype = ctypes.c_ubyte
    states = None
    modern = None
    if get_capabilities(ctypes.byref(capabilities)):
        states = [f"S{index}" for index, supported in enumerate(capabilities.system_s1_to_s5[:4], 1)
                  if supported]
        modern = bool(capabilities.aoac)
        if modern:
            states.insert(0, "S0")
        if capabilities.hybrid_sleep:
            states.append("hybrid_sleep")

    get_plan = powrprof.PowerGetActiveScheme
    guid = ctypes.c_void_p()
    get_plan.argtypes = (wintypes.HANDLE, ctypes.POINTER(ctypes.c_void_p))
    get_plan.restype = wintypes.DWORD
    plan_id = None
    if get_plan(None, ctypes.byref(guid)) == 0 and guid.value:
        try:
            plan_id = str(UUID(bytes_le=ctypes.string_at(guid, 16)))
        finally:
            free = ctypes.windll.kernel32.LocalFree
            free.argtypes = (ctypes.c_void_p,)
            free.restype = ctypes.c_void_p
            free(guid)
    plans = {"381b4222-f694-41f0-9685-ff5bb260df2e": "Balanced",
             "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c": "High performance",
             "a1841308-3541-4fab-bc81-f71556f20b4a": "Power saver"}
    active = plans.get(plan_id, "Custom or OEM plan") if plan_id else None
    data = {"source": "Windows power APIs", "supported_sleep_states": states,
            "modern_standby": modern, "active_plan": active,
            "battery_present": None, "ac_connected": None, "battery_percent": None}
    status = PowerStatus()
    if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(status)):
        data.update(battery_present=not bool(status.battery_flag & 128) if status.battery_flag != 255 else None,
                    ac_connected=bool(status.ac) if status.ac in (0, 1) else None,
                    battery_percent=status.percent if status.percent <= 100 else None)
    return outcome(states is not None and active is not None and data["ac_connected"] is not None and
                   (data["battery_present"] is False or
                    (data["battery_present"] is True and data["battery_percent"] is not None)),
                   data, "Windows sleep and power inventory",
                   "Custom plan names are withheld. Sleep transitions are NOT VERIFIED.")


def reparse(path):
    info = path.lstat()
    return path.is_symlink() or bool(getattr(info, "st_file_attributes", 0) & 0x400)


def workspace():
    cwd = Path.cwd()
    tool_path = Path(__file__).absolute().parent
    anomaly = any(reparse(p) for p in set((*cwd.parents, cwd, *tool_path.parents, tool_path)))
    data = {"cwd": anonymous_path(cwd), "tool_directory": anonymous_path(tool_path),
            "exists": cwd.is_dir(), "reparse_point": anomaly,
            "read_access_hint": os.access(cwd, os.R_OK), "write_access_hint": os.access(cwd, os.W_OK)}
    return outcome(False, data, "Workspace and permission indicators",
                   "Effective write access and full ACLs are NOT VERIFIED.",
                   status="FAIL" if anomaly or not data["exists"] else None)


def network():
    import socket

    families = {}
    for name in ("AF_INET", "AF_INET6"):
        try:
            with socket.socket(getattr(socket, name), socket.SOCK_STREAM):
                families[name] = True
        except (AttributeError, OSError):
            families[name] = False
    evidence = {"local_tcp_socket_creation": families,
                "external_connection": "NOT VERIFIED", "external_login": "NOT VERIFIED"}
    return outcome(False, evidence, "Local network capability",
                   "Sockets are created locally without binding or connecting.")


def quota():
    probe, output = run_command("server_help")
    available = (bool(re.search(r"(?im)^\s*usage:\s+codex app-server\b", output))
                 if probe["state"] == "ok" else None)
    rate_limit = (bool(re.search(r"(?i)account/rateLimits/read|account\s+rate\s+limits", output))
                  if available else None)
    return outcome(False, {"app_server_help": probe, "app_server_candidate": available,
                           "quota_interface_documented_in_help": rate_limit,
                           "poc_prerequisites": "NOT VERIFIED",
                           "remaining_quota": "NOT VERIFIED", "cost_safety": "NOT VERIFIED",
                           "live_stop": "NOT VERIFIED"}, "Quota capability inventory",
                   "Confirm protocol support, authorized account and stop controls during a separately approved PoC.")


def privacy(records):
    serialized = json.dumps(records, ensure_ascii=False)
    home = local_home()
    found = scrub(serialized) != serialized or (home is not None and str(home).lower() in serialized.lower())
    return outcome(False, {"structured_output_only": True, "path_aliases_used": True,
                           "pattern_scan_passed": not found, "formal_security_approval": "NOT VERIFIED"},
                   "Privacy and safety evidence",
                   "Automated checks cover known patterns. Manual disclosure review and actual safety controls remain pending.",
                   status="FAIL" if found else None)


CHECKS = (windows_system, python_runtime, conda, packages, codex_cli, codex_capabilities,
          git, sqlite, scheduler, power, workspace, network, quota)


def collect():
    checked_at = timestamp()
    records = []
    for index, title in enumerate(TITLES, 1):
        try:
            result = CHECKS[index - 1]() if index <= len(CHECKS) else privacy(records)
            status, evidence, summary, limitation = result
        except Exception:
            status = "FAIL" if index == 8 else "NOT VERIFIED"
            evidence, summary = {}, "Check could not complete"
            limitation = "Probe failed before sufficient evidence was collected."
        records.append(scrub(dict(check_id=f"ENV-{index:02}", title=title, status=status,
                                  evidence=evidence, summary=summary, limitation=limitation,
                                  checked_at=checked_at)))
    counts = Counter(item["status"] for item in records)
    return dict(version=VERSION, checked_at=checked_at, checks=records,
                counts={status: counts[status] for status in STATUSES})


def render(report):
    counts = ", ".join(f"{key}={value}" for key, value in report["counts"].items())
    checks = report["checks"]
    generation = report.get("generation_id", "unpublished")
    markdown = ["# Environment Inspector", "", f"Version {report['version']}",
                f"Generation {generation}",
                f"Checked at {report['checked_at']}", "", "## Environment summary", "",
                f"Status counts — {counts}", "",
                "## Required environment blockers", ""]
    blockers = [f"{row['check_id']} ({row['status']})" for row in checks
                if row["check_id"] in {"ENV-01", "ENV-02", "ENV-08"} and row["status"] != "PASS"]
    markdown.extend([", ".join(blockers) or "None detected for Windows, Python and SQLite.",
                     "", "## Pending manual or PoC checks", "",
                     ", ".join(row["check_id"] for row in checks if row["status"] == "NOT VERIFIED") or "None listed.",
                     "", "## Privacy and safety", "",
                     "Paths are masked. Raw command output is omitted. Capability evidence is limited to the probes listed.",
                     "", "## Next step", "",
                     "Review unresolved checks during independent QA and verify portability on a second Windows computer.",
                     "", "## Checks", ""])
    log = [f"{report['checked_at']} Environment Inspector {report['version']} generation={generation}"]
    for row in checks:
        label = f"{row['check_id']} {row['title']} [{row['status']}]"
        markdown.extend([f"### {label}", "", row["summary"], "", "~~~json",
                         json.dumps(row["evidence"], indent=2, ensure_ascii=False),
                         "~~~", "", row["limitation"], ""])
        log.append(f"{row['checked_at']} {label} — {row['summary']}")
    log.append(counts)
    return {
        "environment_report.json": json.dumps(report, indent=2, ensure_ascii=False) + "\n",
        "environment_report.md": "\n".join(markdown) + "\n",
        "environment_check.log": "\n".join(log) + "\n",
    }


class WindowsPublisher:
    """Pin NTFS directory entries and publish from an exclusively held file handle."""

    def __init__(self):
        if os.name != "nt":
            raise OSError("Windows publication safeguards unavailable")
        self.api = ctypes.WinDLL("kernel32.dll", use_last_error=True, winmode=0x800)
        self.open = self.api.CreateFileW
        self.open.argtypes = (wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
                              wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE)
        self.open.restype = wintypes.HANDLE
        self.api.CloseHandle.argtypes = (wintypes.HANDLE,)
        self.api.GetFileInformationByHandleEx.argtypes = (
            wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
        self.api.GetFinalPathNameByHandleW.argtypes = (
            wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD)
        self.api.GetFinalPathNameByHandleW.restype = wintypes.DWORD
        self.api.SetFileInformationByHandle.argtypes = (
            wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
        self.api.FlushFileBuffers.argtypes = (wintypes.HANDLE,)
        self.api.WriteFile.argtypes = (wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD,
                                      ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p)
        self.api.GetDriveTypeW.argtypes = (wintypes.LPCWSTR,)
        self.api.GetVolumeInformationW.argtypes = (
            wintypes.LPCWSTR, wintypes.LPWSTR, wintypes.DWORD, ctypes.c_void_p,
            ctypes.c_void_p, ctypes.c_void_p, wintypes.LPWSTR, wintypes.DWORD)

    def check_volume(self, anchor):
        filesystem = ctypes.create_unicode_buffer(32)
        if (not re.fullmatch(r"[A-Za-z]:\\", anchor)
                or self.api.GetDriveTypeW(anchor) != 3
                or not self.api.GetVolumeInformationW(anchor, None, 0, None, None, None,
                                                       filesystem, len(filesystem))
                or filesystem.value.upper() != "NTFS"):
            raise OSError("Local fixed NTFS is required")

    @contextmanager
    def hold(self, path, access, sharing, disposition, directory=False, allow_hardlinks=False):
        # OPEN_REPARSE_POINT applies to the last component. Its parent is already pinned.
        flags = 0x00200000 | (0x02000000 if directory else 0)
        handle = self.open(str(path), access, sharing, None, disposition, flags, None)
        if handle in (None, ctypes.c_void_p(-1).value):
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            attributes = (wintypes.DWORD * 2)()
            # FileAttributeTagInfo reports the opened object, rather than a second path lookup.
            if not self.api.GetFileInformationByHandleEx(handle, 9, attributes, ctypes.sizeof(attributes)):
                raise ctypes.WinError(ctypes.get_last_error())
            if attributes[0] & 0x400 or bool(attributes[0] & 0x10) != directory:
                raise OSError("Unexpected file type or reparse point")
            if directory:
                name = ctypes.create_unicode_buffer(32768)
                size = self.api.GetFinalPathNameByHandleW(handle, name, len(name), 0)
                if not 0 < size < len(name) or name.value.casefold() != ("\\\\?\\" + str(path)).casefold():
                    raise OSError("Directory handle is not bound to the expected path")
            else:
                class FileStandardInfo(ctypes.Structure):
                    _fields_ = [("allocation", ctypes.c_int64), ("size", ctypes.c_int64),
                                ("links", wintypes.DWORD), ("delete_pending", ctypes.c_ubyte),
                                ("directory", ctypes.c_ubyte)]

                info = FileStandardInfo()
                if (not self.api.GetFileInformationByHandleEx(handle, 1, ctypes.byref(info), ctypes.sizeof(info))
                        or (info.links != 1 and not allow_hardlinks) or info.delete_pending):
                    raise OSError("Unexpected file link count or deletion state")
            yield handle
        finally:
            self.api.CloseHandle(handle)

    def directory(self, path):
        # FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES activates delete sharing checks.
        return self.hold(path, 0x81, 3, 3, directory=True)

    def flush_content(self, handle, payload):
        content = ctypes.create_string_buffer(payload)
        written = wintypes.DWORD()
        if (not self.api.WriteFile(handle, content, len(payload), ctypes.byref(written), None)
                or written.value != len(payload) or not self.api.FlushFileBuffers(handle)):
            raise OSError("Unable to flush report content")

    def write_new(self, path, content):
        with self.hold(path, 0x40000000, 0, 1) as handle:
            self.flush_content(handle, content.encode("utf-8"))

    def publish(self, pending, current, payload):
        name = str(current)
        name_bytes = len(name.encode("utf-16-le"))

        class RenameInfo(ctypes.Structure):
            _fields_ = [("replace", wintypes.DWORD), ("root_directory", wintypes.HANDLE),
                        ("name_bytes", wintypes.DWORD), ("name", wintypes.WCHAR * (name_bytes // 2 + 1))]

        # GENERIC_WRITE | DELETE, exclusive CREATE_NEW. Keep the same handle for rename.
        with self.hold(pending, 0x40010000, 0, 1) as handle:
            self.flush_content(handle, payload)
            info = RenameInfo(1, None, name_bytes, name)
            if not self.api.SetFileInformationByHandle(handle, 3, ctypes.byref(info), ctypes.sizeof(info)):
                raise ctypes.WinError(ctypes.get_last_error())


def count_incomplete_generations(api, generations):
    incomplete = 0
    for path in generations.iterdir():
        if not re.fullmatch(r"[0-9a-f]{32}", path.name):
            continue
        with api.directory(path):
            marker = path / "complete.json"
            if not os.path.lexists(marker):
                incomplete += 1
            elif reparse(marker) or not marker.is_file() or marker.stat().st_nlink != 1:
                raise OSError("Unexpected generation completion marker")
    return incomplete


def validate_generation(report, contents, generation):
    decoded = json.loads(contents["environment_report.json"])
    rows = decoded["checks"]
    ids = [row["check_id"] for row in rows]
    tally = Counter(row["status"] for row in rows)
    if (decoded != report or decoded["generation_id"] != generation
            or ids != [f"ENV-{i:02}" for i in range(1, 15)]
            or set(tally) - set(STATUSES)
            or decoded["counts"] != {key: tally[key] for key in STATUSES}
            or contents != render(decoded)):
        raise OSError("Report generation is inconsistent")


def write_reports(report):
    api = WindowsPublisher()
    api.check_volume(ROOT.anchor)
    reports = ROOT / "reports"
    generations = reports / "generations"
    current = reports / "current.json"
    generation = uuid4().hex
    with ExitStack() as stack:
        # The operator-supplied tool location is the trust anchor. Its ancestors
        # are checked for reparse points; Windows pins the anchor and descendants.
        if any(reparse(path) for path in ROOT.parents):
            raise OSError("Reparse point above the tool directory")
        stack.enter_context(api.directory(ROOT))
        for path in (reports, generations):
            path.mkdir(exist_ok=True)
            stack.enter_context(api.directory(path))
        # Serialize this tool's publishers. No access is requested on existing lock contents.
        stack.enter_context(api.hold(generations / ".publish.lock", 0x80000000, 0, 4))
        for name in (*render(report), "current.json"):
            path = reports / name
            if os.path.lexists(path) and (reparse(path) or not path.is_file() or path.stat().st_nlink != 1):
                raise OSError("Unsafe existing report entry")
        incomplete = count_incomplete_generations(api, generations)
        staged = generations / generation
        staged.mkdir()
        stack.enter_context(api.directory(staged))
        # Existing generations are never reused or deleted. Only the pointer identifies a published set.
        report = scrub(dict(report, generation_id=generation,
                            incomplete_generations_detected=incomplete))
        files = render(report)
        if any(scrub(content) != content for content in files.values()):
            raise OSError("Report failed privacy scan")
        for name, content in files.items():
            api.write_new(staged / name, content)
        for name in files:
            # Block writes/deletes during verification and publication.
            stack.enter_context(api.hold(staged / name, 0x80000000, 1, 3))
        actual = {name: (staged / name).read_text(encoding="utf-8") for name in files}
        validate_generation(report, actual, generation)
        api.write_new(staged / "complete.json", json.dumps({"generation_id": generation}) + "\n")
        api.publish(staged / ".current.pending", current,
                    (json.dumps({"generation_id": generation}) + "\n").encode("utf-8"))
    return generation


