"""Shared core for Automation Studio hooks (standard library only).

Responsibilities are split so each part can be tested on its own:

* stdin parsing         -> parse_event()
* trusted root / context -> trusted_root_info(), check_context()
* verdict model          -> Decision (deny / ask / neutral), Reason codes
* hook output rendering  -> render(), render_failure()
* reserved H5 interface  -> EvidenceSink, build_evidence_record()

Hooks never emit "allow". A neutral verdict produces no output, so Claude
Code's normal permission flow (Manual Mode prompts, deny rules) still applies.
Output never contains the raw command, the full tool input or file content:
only a fixed reason code and a fixed message.
"""

from __future__ import annotations

import json
import ntpath
import os
import re
from dataclasses import dataclass
from pathlib import Path

DENY = "deny"
ASK = "ask"
NEUTRAL = "neutral"
VERDICTS = frozenset({DENY, ASK, NEUTRAL})

MAX_STDIN_BYTES = 8 * 1024 * 1024
SUPPORTED_EVENT = "PreToolUse"
PRE_TOOL_USE = SUPPORTED_EVENT
POST_TOOL_USE = "PostToolUse"
SUPPORTED_EVENTS = frozenset({PRE_TOOL_USE, POST_TOOL_USE})
KNOWN_TOOLS = frozenset({"Edit", "Write", "Bash", "PowerShell"})

FILE_ATTRIBUTE_DIRECTORY = 0x10
FILE_ATTRIBUTE_REPARSE_POINT = 0x400


class Reason:
    """Fixed reason codes. Values are the codes themselves."""

    # input / runtime
    INPUT_TOO_LARGE = "INPUT_TOO_LARGE"
    INPUT_NOT_UTF8 = "INPUT_NOT_UTF8"
    INPUT_MALFORMED_JSON = "INPUT_MALFORMED_JSON"
    INPUT_NOT_OBJECT = "INPUT_NOT_OBJECT"
    INPUT_MISSING_FIELD = "INPUT_MISSING_FIELD"
    INPUT_INVALID_FIELD = "INPUT_INVALID_FIELD"
    UNSUPPORTED_EVENT = "UNSUPPORTED_EVENT"
    UNSUPPORTED_TOOL = "UNSUPPORTED_TOOL"
    UNKNOWN_HOOK = "UNKNOWN_HOOK"
    HOOK_NOT_IMPLEMENTED = "HOOK_NOT_IMPLEMENTED"
    INTERNAL_ERROR = "INTERNAL_ERROR"
    ROOT_UNTRUSTED = "ROOT_UNTRUSTED"
    CONTEXT_PROJECT_DIR_MISSING = "CONTEXT_PROJECT_DIR_MISSING"
    CONTEXT_PROJECT_DIR_MISMATCH = "CONTEXT_PROJECT_DIR_MISMATCH"
    CONTEXT_CWD_INVALID = "CONTEXT_CWD_INVALID"
    CONTEXT_CWD_OUTSIDE = "CONTEXT_CWD_OUTSIDE"
    # H1 path
    PATH_INVALID = "PATH_INVALID"
    PATH_DEVICE = "PATH_DEVICE"
    PATH_UNC = "PATH_UNC"
    PATH_ADS = "PATH_ADS"
    PATH_TRAVERSAL = "PATH_TRAVERSAL"
    PATH_TRAILING_DOT_SPACE = "PATH_TRAILING_DOT_SPACE"
    PATH_RESERVED_NAME = "PATH_RESERVED_NAME"
    PATH_SHORTNAME_SUSPECT = "PATH_SHORTNAME_SUSPECT"
    PATH_OUTSIDE_ROOT = "PATH_OUTSIDE_ROOT"
    PATH_IS_ROOT = "PATH_IS_ROOT"
    PATH_PROTECTED = "PATH_PROTECTED"
    PATH_REPARSE = "PATH_REPARSE"
    PATH_IS_DIRECTORY = "PATH_IS_DIRECTORY"
    PATH_FS_ERROR = "PATH_FS_ERROR"
    # H1 authorization
    AUTH_MISSING = "AUTH_MISSING"
    AUTH_UNREADABLE = "AUTH_UNREADABLE"
    AUTH_MALFORMED = "AUTH_MALFORMED"
    AUTH_NOT_YET_VALID = "AUTH_NOT_YET_VALID"
    AUTH_EXPIRED = "AUTH_EXPIRED"
    AUTH_ROOT_MISMATCH = "AUTH_ROOT_MISMATCH"
    AUTH_OPERATION_DENIED = "AUTH_OPERATION_DENIED"
    AUTH_PATH_NOT_ALLOWED = "AUTH_PATH_NOT_ALLOWED"
    H1_AUTHORIZED = "H1_AUTHORIZED"
    # H2 shell (deny)
    SHELL_RECURSIVE_DELETE = "SHELL_RECURSIVE_DELETE"
    SHELL_RISKY_DELETE = "SHELL_RISKY_DELETE"
    SHELL_GIT_DANGEROUS = "SHELL_GIT_DANGEROUS"
    SHELL_PACKAGE_INSTALL = "SHELL_PACKAGE_INSTALL"
    SHELL_DOWNLOAD = "SHELL_DOWNLOAD"
    SHELL_ENV_POLICY = "SHELL_ENV_POLICY"
    SHELL_REGISTRY_WRITE = "SHELL_REGISTRY_WRITE"
    SHELL_PROTECTED_WRITE = "SHELL_PROTECTED_WRITE"
    SHELL_EXTERNAL_WRITE = "SHELL_EXTERNAL_WRITE"
    SHELL_SHORTNAME_TARGET = "SHELL_SHORTNAME_TARGET"
    # H2 shell (ask)
    SHELL_ENCODED_COMMAND = "SHELL_ENCODED_COMMAND"
    SHELL_INVOKE_EXPRESSION = "SHELL_INVOKE_EXPRESSION"
    SHELL_NESTED_SHELL = "SHELL_NESTED_SHELL"
    SHELL_START_PROCESS = "SHELL_START_PROCESS"
    SHELL_INDIRECT_EXEC = "SHELL_INDIRECT_EXEC"
    SHELL_OBFUSCATION = "SHELL_OBFUSCATION"
    SHELL_UNRESOLVED_PATH = "SHELL_UNRESOLVED_PATH"
    SHELL_UNPARSEABLE = "SHELL_UNPARSEABLE"
    SHELL_NO_FINDING = "SHELL_NO_FINDING"
    # H4 python syntax check (PostToolUse feedback only)
    PY_CHECK_OK = "PY_CHECK_OK"
    PY_NOT_PYTHON = "PY_NOT_PYTHON"
    PY_SYNTAX_ERROR = "PY_SYNTAX_ERROR"
    PY_COMPILE_ERROR = "PY_COMPILE_ERROR"
    PY_ENCODING_ERROR = "PY_ENCODING_ERROR"
    PY_TOO_LARGE = "PY_TOO_LARGE"
    PY_FILE_MISSING = "PY_FILE_MISSING"
    PY_READ_ERROR = "PY_READ_ERROR"
    PY_ANALYSIS_LIMIT = "PY_ANALYSIS_LIMIT"
    # H5 evidence (notice only; never changes a decision)
    EVIDENCE_WRITE_FAILED = "EVIDENCE_WRITE_FAILED"


REASON_MESSAGES = {
    Reason.INPUT_TOO_LARGE: "hook input exceeds size limit",
    Reason.INPUT_NOT_UTF8: "hook input is not valid UTF-8",
    Reason.INPUT_MALFORMED_JSON: "hook input is not valid JSON",
    Reason.INPUT_NOT_OBJECT: "hook input is not a JSON object",
    Reason.INPUT_MISSING_FIELD: "hook input lacks a required field",
    Reason.INPUT_INVALID_FIELD: "hook input field has an invalid type",
    Reason.UNSUPPORTED_EVENT: "hook event is not supported",
    Reason.UNSUPPORTED_TOOL: "tool is not supported by this hook",
    Reason.UNKNOWN_HOOK: "unknown hook selector",
    Reason.HOOK_NOT_IMPLEMENTED: "hook is reserved and not implemented",
    Reason.INTERNAL_ERROR: "internal hook error",
    Reason.ROOT_UNTRUSTED: "hook program location cannot be trusted",
    Reason.CONTEXT_PROJECT_DIR_MISSING: "CLAUDE_PROJECT_DIR is missing",
    Reason.CONTEXT_PROJECT_DIR_MISMATCH: "CLAUDE_PROJECT_DIR does not match the trusted root",
    Reason.CONTEXT_CWD_INVALID: "cwd is invalid",
    Reason.CONTEXT_CWD_OUTSIDE: "cwd is outside the trusted root",
    Reason.PATH_INVALID: "target path is invalid or ambiguous",
    Reason.PATH_DEVICE: "device or namespace path is not permitted",
    Reason.PATH_UNC: "UNC path is not permitted",
    Reason.PATH_ADS: "alternate data stream path is not permitted",
    Reason.PATH_TRAVERSAL: "path traversal component is not permitted",
    Reason.PATH_TRAILING_DOT_SPACE: "path component ends with dot or space",
    Reason.PATH_RESERVED_NAME: "Windows reserved device name in path",
    Reason.PATH_SHORTNAME_SUSPECT: "path component looks like an 8.3 short name; not permitted",
    Reason.PATH_OUTSIDE_ROOT: "target is outside the workspace root",
    Reason.PATH_IS_ROOT: "target is the workspace root itself",
    Reason.PATH_PROTECTED: "target is a protected file or directory",
    Reason.PATH_REPARSE: "reparse point found on the target path",
    Reason.PATH_IS_DIRECTORY: "target is an existing directory",
    Reason.PATH_FS_ERROR: "file system check failed",
    Reason.AUTH_MISSING: "work package authorization is missing",
    Reason.AUTH_UNREADABLE: "work package authorization cannot be read",
    Reason.AUTH_MALFORMED: "work package authorization is malformed",
    Reason.AUTH_NOT_YET_VALID: "work package authorization is not yet valid",
    Reason.AUTH_EXPIRED: "work package authorization has expired",
    Reason.AUTH_ROOT_MISMATCH: "authorization root does not match the trusted root",
    Reason.AUTH_OPERATION_DENIED: "operation is not authorized",
    Reason.AUTH_PATH_NOT_ALLOWED: "path is not authorized for this work package",
    Reason.H1_AUTHORIZED: "path authorized; normal permission flow continues",
    Reason.SHELL_RECURSIVE_DELETE: "recursive delete command",
    Reason.SHELL_RISKY_DELETE: "high-risk delete command",
    Reason.SHELL_GIT_DANGEROUS: "prohibited git operation",
    Reason.SHELL_PACKAGE_INSTALL: "package installation command",
    Reason.SHELL_DOWNLOAD: "unapproved download command",
    Reason.SHELL_ENV_POLICY: "execution policy, PATH or persistent environment change",
    Reason.SHELL_REGISTRY_WRITE: "registry write command",
    Reason.SHELL_PROTECTED_WRITE: "write to a protected file",
    Reason.SHELL_EXTERNAL_WRITE: "write outside the workspace root",
    Reason.SHELL_SHORTNAME_TARGET: "write target looks like an 8.3 short name; not permitted",
    Reason.SHELL_ENCODED_COMMAND: "encoded command; manual review required",
    Reason.SHELL_INVOKE_EXPRESSION: "dynamic expression evaluation; manual review required",
    Reason.SHELL_NESTED_SHELL: "nested shell; manual review required",
    Reason.SHELL_START_PROCESS: "process launch; manual review required",
    Reason.SHELL_INDIRECT_EXEC: "indirect execution; manual review required",
    Reason.SHELL_OBFUSCATION: "obfuscation pattern; manual review required",
    Reason.SHELL_UNRESOLVED_PATH: "write target cannot be resolved; manual review required",
    Reason.SHELL_UNPARSEABLE: "command cannot be reliably analysed; manual review required",
    Reason.SHELL_NO_FINDING: "no high-risk pattern found; normal permission flow continues",
    Reason.PY_CHECK_OK: "python syntax and compile check passed",
    Reason.PY_NOT_PYTHON: "not a python file; check skipped",
    Reason.PY_SYNTAX_ERROR: "python syntax error; the write already happened",
    Reason.PY_COMPILE_ERROR: "python compile check failed; the write already happened",
    Reason.PY_ENCODING_ERROR: "python source encoding is invalid; the write already happened",
    Reason.PY_TOO_LARGE: "python source exceeds the check size limit; not checked",
    Reason.PY_FILE_MISSING: "python file not found; not checked",
    Reason.PY_READ_ERROR: "python file cannot be read; not checked",
    Reason.PY_ANALYSIS_LIMIT: "python source exceeds analysis limits; not checked",
    Reason.EVIDENCE_WRITE_FAILED: "evidence record could not be written; decision unchanged",
}

# Protected locations, relative to the trusted root, lower case.
PROTECTED_FILES = frozenset({
    ("claude.md",),
    ("governance", "approval_record.md"),
    ("governance", "tool_trust.json"),
    (".claude", "settings.json"),
    (".claude", "settings.local.json"),
    ("governance", "hook_authorization.json"),  # future authorization source
})
PROTECTED_PREFIXES = (
    (".git",),
    ("src", "as_hooks"),  # hook program itself
    (".claude", "hooks"),  # reserved for future hook wiring
    ("evidence", "raw"),  # hook evidence log: written only by the hook process
)
# Name-based fallback used by H2 when a shell path cannot be resolved reliably.
PROTECTED_BASENAMES = frozenset({
    "claude.md", "approval_record.md", "tool_trust.json", "settings.json",
    "settings.local.json", "hook_authorization.json", "hook_events.jsonl",
})
PROTECTED_COMPONENTS = frozenset({".git", "as_hooks"})


class HookInputError(Exception):
    """Invalid hook input. Carries a fixed reason code only."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class RootError(Exception):
    """The trusted root cannot be established."""


@dataclass(frozen=True)
class Decision:
    verdict: str
    reason: str
    line: int | None = None  # optional source line number (H4 feedback only)

    def __post_init__(self):
        if self.verdict not in VERDICTS:
            raise ValueError("invalid verdict")
        if self.reason not in REASON_MESSAGES:
            raise ValueError("unknown reason code")
        if self.line is not None and (type(self.line) is not int or self.line < 1):
            raise ValueError("invalid line number")


@dataclass(frozen=True)
class RootInfo:
    """Absolute Windows directory, compared by components (never startswith)."""

    path: str
    drive: str  # lower case, e.g. "c:"
    parts: tuple  # lower-case components below the drive

    @classmethod
    def from_path(cls, path: str) -> "RootInfo":
        if not isinstance(path, str) or not path or "\x00" in path:
            raise ValueError("invalid root")
        norm = ntpath.normpath(path.replace("/", "\\"))
        drive, rest = ntpath.splitdrive(norm)
        if not re.fullmatch(r"[A-Za-z]:", drive) or not rest.startswith("\\"):
            raise ValueError("root must be an absolute drive path")
        parts = tuple(p for p in rest.split("\\") if p)
        if not parts or any(p in (".", "..") for p in parts):
            raise ValueError("invalid root components")
        return cls(norm, drive.lower(), tuple(p.lower() for p in parts))

    def contains(self, drive: str, parts_lower) -> bool:
        parts_lower = tuple(parts_lower)
        n = len(self.parts)
        return (
            drive.lower() == self.drive
            and len(parts_lower) >= n
            and parts_lower[:n] == self.parts
        )

    def same_as(self, other: "RootInfo") -> bool:
        return self.drive == other.drive and self.parts == other.parts


# ---------------------------------------------------------------- stdin

def _reject_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def _reject_constant(_name):
    raise ValueError("non-finite number")


def parse_event(raw: bytes) -> dict:
    """Parse UTF-8 JSON hook input. Raises HookInputError with a fixed code."""
    if not isinstance(raw, (bytes, bytearray)):
        raise HookInputError(Reason.INPUT_INVALID_FIELD)
    if len(raw) > MAX_STDIN_BYTES:
        raise HookInputError(Reason.INPUT_TOO_LARGE)
    try:
        text = bytes(raw).decode("utf-8")
    except UnicodeDecodeError:
        raise HookInputError(Reason.INPUT_NOT_UTF8) from None
    if text.startswith("﻿"):
        text = text[1:]
    try:
        data = json.loads(
            text,
            object_pairs_hook=_reject_duplicates,
            parse_constant=_reject_constant,
        )
    except (ValueError, RecursionError):
        raise HookInputError(Reason.INPUT_MALFORMED_JSON) from None
    if not isinstance(data, dict):
        raise HookInputError(Reason.INPUT_NOT_OBJECT)
    for key in ("hook_event_name", "tool_name", "tool_input", "cwd"):
        if key not in data:
            raise HookInputError(Reason.INPUT_MISSING_FIELD)
    if not isinstance(data["hook_event_name"], str) or not isinstance(data["tool_name"], str):
        raise HookInputError(Reason.INPUT_INVALID_FIELD)
    if not isinstance(data["tool_input"], dict) or not isinstance(data["cwd"], str):
        raise HookInputError(Reason.INPUT_INVALID_FIELD)
    return data


def require_str_field(tool_input: dict, key: str) -> str:
    if key not in tool_input:
        raise HookInputError(Reason.INPUT_MISSING_FIELD)
    value = tool_input[key]
    if not isinstance(value, str):
        raise HookInputError(Reason.INPUT_INVALID_FIELD)
    return value


# ---------------------------------------------------------------- root / context

def trusted_root_info(module_file: str = __file__) -> RootInfo:
    """Derive the root from this program's own location: <root>/src/as_hooks/common.py.

    Fails closed if the location resolves differently (junction, symlink or
    other reparse point on the program path) or the layout is unexpected.
    """
    here = os.path.abspath(module_file)
    try:
        resolved = str(Path(here).resolve(strict=True))
    except OSError:
        raise RootError("cannot resolve program location") from None
    if ntpath.normcase(here) != ntpath.normcase(resolved):
        raise RootError("program location resolves elsewhere")
    pkg_dir = ntpath.dirname(here)
    src_dir = ntpath.dirname(pkg_dir)
    if ntpath.basename(pkg_dir).lower() != "as_hooks" or ntpath.basename(src_dir).lower() != "src":
        raise RootError("unexpected program layout")
    try:
        return RootInfo.from_path(ntpath.dirname(src_dir))
    except ValueError:
        raise RootError("invalid root") from None


def check_context(event: dict, env, root: RootInfo):
    """Cross-check CLAUDE_PROJECT_DIR and cwd against the trusted root.

    Environment values are never trusted on their own: they must agree with
    the root derived from the program location. Returns a reason code or None.
    """
    project_dir = env.get("CLAUDE_PROJECT_DIR") if env is not None else None
    if not project_dir:
        return Reason.CONTEXT_PROJECT_DIR_MISSING
    try:
        if not RootInfo.from_path(project_dir).same_as(root):
            return Reason.CONTEXT_PROJECT_DIR_MISMATCH
    except ValueError:
        return Reason.CONTEXT_PROJECT_DIR_MISMATCH
    try:
        cwd = RootInfo.from_path(event.get("cwd"))
    except ValueError:
        return Reason.CONTEXT_CWD_INVALID
    if not root.contains(cwd.drive, cwd.parts):
        return Reason.CONTEXT_CWD_OUTSIDE
    return None


# ---------------------------------------------------------------- output

def render(decision: Decision, hook_label: str):
    """Convert a decision to (exit_code, stdout, stderr). Never emits allow."""
    if decision.verdict == NEUTRAL:
        return 0, "", ""
    if decision.verdict not in (DENY, ASK):
        raise ValueError("verdict cannot be rendered")
    payload = {
        "hookSpecificOutput": {
            "hookEventName": SUPPORTED_EVENT,
            "permissionDecision": decision.verdict,
            "permissionDecisionReason": "AS-%s %s: %s" % (
                hook_label, decision.reason, REASON_MESSAGES[decision.reason]),
        }
    }
    if payload["hookSpecificOutput"]["permissionDecision"] == "allow":
        raise ValueError("allow is never emitted")
    return 0, json.dumps(payload, ensure_ascii=True, separators=(",", ":")), ""


def render_failure(code: str):
    """Fail closed: exit 2 blocks a PreToolUse call; stderr carries only the code."""
    if code not in REASON_MESSAGES:
        code = Reason.INTERNAL_ERROR
    return 2, "", "AS-HOOK BLOCKED %s: %s\n" % (code, REASON_MESSAGES[code])


def evidence_failure_notice() -> str:
    """Fixed stderr notice appended when the evidence sink fails. It carries
    no record content and does not change the exit code or stdout."""
    code = Reason.EVIDENCE_WRITE_FAILED
    return "AS-HOOK NOTICE %s: %s\n" % (code, REASON_MESSAGES[code])


def render_post(decision: Decision, hook_label: str):
    """PostToolUse feedback. The tool has already run: "block" only adds the
    reason next to the tool result for Claude; it cannot stop or roll back
    the write. Neutral produces no output. Never emits allow."""
    if decision.verdict == NEUTRAL:
        return 0, "", ""
    if decision.verdict != DENY:
        raise ValueError("verdict cannot be rendered for PostToolUse")
    reason = "AS-%s %s: %s" % (hook_label, decision.reason, REASON_MESSAGES[decision.reason])
    if decision.line is not None:
        reason += " (line %d)" % decision.line
    payload = {"decision": "block", "reason": reason}
    return 0, json.dumps(payload, ensure_ascii=True, separators=(",", ":")), ""


def render_post_failure(code: str):
    """PostToolUse errors are non-blocking (exit 1): exit 2 would not undo
    anything after the tool ran. stderr carries only the code."""
    if code not in REASON_MESSAGES:
        code = Reason.INTERNAL_ERROR
    return 1, "", "AS-HOOK ERROR %s: %s\n" % (code, REASON_MESSAGES[code])


# ---------------------------------------------------------------- H5 reserved interface

class EvidenceSink:
    """Reserved for H5. The default sink records nothing.

    A future H5 implementation receives only build_evidence_record() output
    (no command text, no tool input, no content). A sink failure must never
    change a decision.
    """

    def record(self, record: dict) -> None:  # pragma: no cover - interface
        return None


def build_evidence_record(hook_label: str, event_name: str, tool_name: str, decision: Decision) -> dict:
    return {
        "hook": hook_label,
        "event": event_name if event_name in SUPPORTED_EVENTS else "<other>",
        "tool": tool_name if tool_name in KNOWN_TOOLS else "<other>",
        "decision": decision.verdict,
        "reason": decision.reason,
    }
