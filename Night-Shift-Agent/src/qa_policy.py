"""Approved formal QA launch policy and gate logic (NSA-DAY3-WP02-R01, NSA-IQA-03).

The approved policy is fixed here, like the tool pins in wp01.PINS: the
evidence root, where QA copies may live, the protected locations a caller
cannot remove, and the exact launcher files that may be started. Callers may
only add protected locations.

This is application-level governance for the supported QA entry point. It is
not an operating-system security boundary: a process running as the same
account can still start any Python file directly.
"""
from contextlib import ExitStack
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import stat
import sys

import git_boundary
import inspector
import wp01

GATE_TOKEN = "NSA-IQA-03"
REFUSED = 3
EVIDENCE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\.json\Z")
COPY_FOLDERS = ("src", "tests")


@dataclass(frozen=True)
class Policy:
    evidence_root: Path
    qa_parent: Path
    qa_name: re.Pattern
    protected: tuple
    launchers: dict = field(default_factory=dict)
    entry: frozenset = frozenset()  # launchers that may be named; the rest are children
    arguments: dict = field(default_factory=dict)  # exact argument templates per entry launcher


def _home_locations():
    try:
        home = Path.home()
    except (RuntimeError, OSError):
        return ()
    return (home / "Projects", home)


WORK_ROOT = Path(r"C:\NSA-Work")
APPROVED = Policy(
    evidence_root=WORK_ROOT / "Evidence",
    qa_parent=WORK_ROOT,
    qa_name=re.compile(r"NSA-QA-[A-Za-z0-9._-]{1,60}\Z"),
    protected=(WORK_ROOT / "NSA-Development-V1.1", WORK_ROOT / "Backups", WORK_ROOT / "Evidence",
               WORK_ROOT / "NSA-Independent-QA-WP02", *_home_locations()),
    launchers={
        # WP02-R03 (NSA-IQA-06): formal verdict + exit code. Previous WP02-R01 digests:
        # run_batches 720022749e0c02f2982af59d78ac1e7a4d280d608fd96fb35ea2a114b3c9948b,
        # launch_probe 6dabd6d209d89ad1aa6b6ca01bf73cdba3ea51e23b52bd052b3c09a5e134d469.
        "run_batches.py": "e694b83bc18a3d725800f902b6b08a7115234b7d36f2fd7f66745d171f796cb6",
        "launch_probe.py": "327b0f7dc15b76827d4b2f5ba4e520ca6c9d439bac08d73492920737656b041a",
        "batch_child.py": "e9dc1c400a57ffb994c4f6854a8f51be1a1bf35091176af65a0dd08d7885b6dd",
        "probes.py": "3cb06d40f906199313294c477ebb8d738aa922fa71b86be82d5db4ce60e78e25",
    },
    entry=frozenset(("run_batches.py", "launch_probe.py")),
    # launch_probe.py <name> would run any <name>.py beside it; only the approved probe set is allowed.
    arguments={"run_batches.py": ("{git}",), "launch_probe.py": ("probes", "{git}")},
)


def _digest(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _regular_file(path):
    info = os.lstat(path)
    return stat.S_ISREG(info.st_mode) and not inspector.reparse(Path(path)) and info.st_nlink == 1


def evidence_target(policy, value):
    """A new, not yet existing evidence file directly inside a directory under the root."""
    try:
        target = wp01.checked(Path(value), missing=True)
        root = wp01.checked(policy.evidence_root)
    except (OSError, ValueError) as exc:
        raise ValueError("evidence_path_unsafe") from exc
    if (not target.is_relative_to(root) or not EVIDENCE_NAME.fullmatch(target.name)
            or not target.parent.is_dir() or os.path.lexists(target)):
        raise ValueError("evidence_path_refused")
    return target


def write_evidence(target, record):
    with open(target, "xb") as stream:  # exclusive creation: never replaces existing evidence
        stream.write(json.dumps(record, indent=2, sort_keys=True).encode("utf-8"))


def verify_launchers(policy, q):
    for name, expected in policy.launchers.items():
        path = q / name
        try:
            wp01.checked(path)
            if not _regular_file(path) or _digest(path) != expected:
                return f"launcher_digest_mismatch:{name}"
        except (OSError, ValueError):
            return f"launcher_missing_or_unsafe:{name}"
    return None


def verify_copies(q):
    mvp = q.parents[1]
    for folder in COPY_FOLDERS:
        mine = {p.relative_to(q / folder).as_posix(): p for p in (q / folder).rglob("*") if p.is_file()}
        theirs = {p.relative_to(mvp / folder).as_posix(): p for p in (mvp / folder).rglob("*") if p.is_file()}
        if set(mine) != set(theirs) or any(_digest(mine[k]) != _digest(theirs[k]) for k in mine):
            return f"qa_copy_mismatch:{folder}"
    return None


def _same_arguments(policy, launcher, args, exe):
    template = policy.arguments.get(launcher)
    if template is None or len(template) != len(args):
        return False
    norm = lambda value: os.path.normcase(os.path.abspath(value))
    for expected, actual in zip(template, args):
        if expected == "{git}":
            if exe is None or norm(actual) != norm(exe):
                return False
        elif actual != expected:
            return False
    return True


def authorize(policy, q, launcher, exe=None, extra_protected=(), args=()):
    """Decide without writing anything. Returns (allowed, decision)."""
    decision = {"launcher": launcher, "qa_root": inspector.anonymous_path(q)}

    def refuse(reason, **more):
        return False, dict(decision, reason=reason, **more)

    try:
        q = wp01.checked(Path(q))
        parent = wp01.checked(policy.qa_parent)
    except (OSError, ValueError):
        return refuse("qa_location_unverifiable")
    if not q.is_relative_to(parent) or q == parent or not policy.qa_name.fullmatch(q.relative_to(parent).parts[0]):
        return refuse("qa_location_outside_policy")
    if launcher not in policy.launchers or launcher not in policy.entry:
        return refuse("launcher_not_approved")
    if not _same_arguments(policy, launcher, tuple(args), exe):
        return refuse("launcher_arguments_not_approved")
    boundary = git_boundary.preflight(q, exe, protected=(*policy.protected, *extra_protected))
    decision["boundary"] = boundary
    if not boundary["allowed"]:
        return refuse(boundary["reason"])
    problem = verify_launchers(policy, q) or verify_copies(q)
    if problem:
        return refuse(problem)
    return True, dict(decision, reason=None)


def gate_main(policy, argv):
    """qa_preflight_gate.py <GIT> <EVIDENCE_JSON> [--protect DIR]... -- <LAUNCHER> [ARGS...]"""
    q = Path(argv[0]).absolute().parent if argv and argv[0].endswith(".py") else None
    args = argv[1:]
    if q is None or "--" not in args or len(args) < 4:
        print("QA PREFLIGHT REFUSED: usage", flush=True)
        return 2
    split = args.index("--")
    head, launch = args[:split], args[split + 1:]
    git, evidence, *rest = head
    extra = []
    while rest:
        if len(rest) < 2 or rest[0] != "--protect":
            print("QA PREFLIGHT REFUSED: usage", flush=True)
            return 2
        extra.append(Path(rest[1]))
        rest = rest[2:]
    if not launch:
        print("QA PREFLIGHT REFUSED: usage", flush=True)
        return 2
    try:
        target = evidence_target(policy, evidence)
    except ValueError as exc:
        print(f"QA PREFLIGHT REFUSED: {exc}", flush=True)
        return REFUSED
    record = {"gate": GATE_TOKEN, "checked_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "policy_protected_count": len(policy.protected), "caller_protected_count": len(extra)}
    try:
        with wp01.trusted_tool("python", sys.executable), wp01.trusted_tool("git", git) as exe:
            allowed, decision = authorize(policy, q, launch[0], exe, extra, launch[1:])
    except (OSError, ValueError) as exc:
        allowed, decision = False, {"reason": f"tool_unverified:{type(exc).__name__}"}
    record.update(decision, allowed=allowed)
    write_evidence(target, record)
    if not allowed:
        print(f"QA PREFLIGHT REFUSED: {decision['reason']}", flush=True)
        return REFUSED
    for folder in ("runtime", "evidence"):
        wp01.checked(q / folder, missing=True).mkdir(exist_ok=True)
    print("QA PREFLIGHT PASS", flush=True)
    api = inspector.WindowsPublisher()
    with ExitStack() as stack:
        stack.enter_context(api.directory(q))
        for name in policy.launchers:  # read-share only: no replacement while QA runs
            stack.enter_context(api.hold(q / name, 0x80000000, 1, 3))
        if verify_launchers(policy, q):  # re-check while the files are held
            print("QA PREFLIGHT REFUSED: launcher changed", flush=True)
            return REFUSED
        sys.argv = [str(q / launch[0]), *launch[1:]]
        runpy.run_path(str(q / launch[0]), init_globals={"__nsa_qa_gate__": GATE_TOKEN}, run_name="__main__")
    return 0
