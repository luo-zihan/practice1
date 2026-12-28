"""H1: path and work package authorization guard for Edit / Write.

Verdicts: deny or neutral. H1 never approves anything: neutral hands the
call back to Claude Code's normal permission flow. Any doubt resolves to deny.

Order of checks:
  tool -> path syntax -> workspace boundary -> protected files ->
  suspected 8.3 short names (deny: an alias cannot be resolved safely) ->
  reparse points (drive root, every ancestor of the trusted root, the root,
  and every existing component below it; nearest existing parent for new
  targets) -> authorization (presence, schema, validity window, root,
  operation, path pattern).

Limits (stated, not hidden):
  * Checks run before the tool acts. Another process can change the file
    system afterwards (TOCTOU); H1 cannot prevent that.
  * Short-name (8.3) aliases are only detected heuristically ("~digit").
"""

from __future__ import annotations

import fnmatch
import json
import ntpath
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone

from . import common
from .common import (
    DENY, NEUTRAL, Decision, HookInputError, Reason, RootInfo,
    FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
)

SUPPORTED_TOOLS = frozenset({"Edit", "Write"})
AUTH_RELATIVE_PATH = ("governance", "hook_authorization.json")
AUTH_SCHEMA_VERSION = "1"
AUTH_MAX_BYTES = 64 * 1024
MAX_PATH_CHARS = 4096

_RESERVED_BASE = frozenset(
    ["con", "prn", "aux", "nul", "conin$", "conout$"]
    + ["com%s" % c for c in "123456789¹²³"]
    + ["lpt%s" % c for c in "123456789¹²³"]
)
_INVALID_CHARS = set('*?"<>|')
_SHORTNAME_RE = re.compile(r"~\d")
WORK_PACKAGE_MAX_CHARS = 64  # total length, the "AS-" prefix included
_WP_RE = re.compile(r"AS-[A-Z0-9][A-Z0-9-]{0,60}")  # used with fullmatch() only
_AUTH_KEYS = frozenset({"schema_version", "work_package", "root", "operations", "paths", "not_before", "expires"})
_SEGMENT_FORBIDDEN = set('\\:?[]<>|"')


def is_valid_work_package(value) -> bool:
    """The single work package id rule shared by H1 and H5.

    fullmatch() only (re.match with "$" would accept a trailing newline).
    ASCII upper-case letters, digits and "-"; the first character after
    "AS-" is a letter or digit; 4..64 characters in total, "AS-" included.
    Control characters, whitespace and non-ASCII characters never match.
    """
    return (isinstance(value, str) and len(value) <= WORK_PACKAGE_MAX_CHARS
            and _WP_RE.fullmatch(value) is not None)


class FileSystemError(Exception):
    pass


class AuthorizationError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class RealFileSystem:
    """Read-only Windows attribute lookup. None means 'does not exist'."""

    def lstat_attributes(self, path: str):
        try:
            st = os.lstat(path)
        except (FileNotFoundError, NotADirectoryError):
            return None
        except OSError:
            raise FileSystemError("lstat failed") from None
        attrs = getattr(st, "st_file_attributes", None)
        if attrs is None:
            raise FileSystemError("file attributes unavailable on this platform")
        return attrs


# ---------------------------------------------------------------- path analysis

@dataclass(frozen=True)
class PathAnalysis:
    code: str | None          # deny reason, or None
    shortname: bool           # suspected 8.3 alias (callers deny)
    abs_path: str | None      # normalized absolute path when code is None
    rel_parts: tuple          # original-case components below root
    rel_lower: tuple


def _component_problem(comp: str):
    if comp == "..":
        return Reason.PATH_TRAVERSAL
    if comp.endswith(".") or comp.endswith(" "):
        return Reason.PATH_TRAILING_DOT_SPACE
    base = comp.split(".", 1)[0].rstrip(" ").lower()
    if base in _RESERVED_BASE:
        return Reason.PATH_RESERVED_NAME
    return None


def analyze_path(raw, cwd: str, root: RootInfo) -> PathAnalysis:
    """Pure syntactic and boundary analysis. No file system access."""

    def fail(code):
        return PathAnalysis(code, False, None, (), ())

    if not isinstance(raw, str) or not raw or len(raw) > MAX_PATH_CHARS:
        return fail(Reason.PATH_INVALID)
    if any(ord(ch) < 32 for ch in raw):
        return fail(Reason.PATH_INVALID)
    p = raw.replace("/", "\\")
    if p.startswith("\\\\?\\") or p.startswith("\\\\.\\") or p.startswith("\\??\\"):
        return fail(Reason.PATH_DEVICE)
    if p.startswith("\\\\"):
        return fail(Reason.PATH_UNC)
    drive, rest = ntpath.splitdrive(p)
    if drive:
        if not re.fullmatch(r"[A-Za-z]:", drive):
            return fail(Reason.PATH_UNC)
        if not rest.startswith("\\"):
            return fail(Reason.PATH_INVALID)  # drive-relative, e.g. C:foo
    elif rest.startswith("\\"):
        return fail(Reason.PATH_INVALID)      # root-relative, drive ambiguous
    if ":" in rest:
        return fail(Reason.PATH_ADS)
    if any(ch in _INVALID_CHARS for ch in rest):
        return fail(Reason.PATH_INVALID)

    if drive:
        abs_drive, comps = drive, [c for c in rest.split("\\") if c]
    else:
        try:
            cwd_info = RootInfo.from_path(cwd)
        except ValueError:
            return fail(Reason.PATH_INVALID)
        if not root.contains(cwd_info.drive, cwd_info.parts):
            return fail(Reason.PATH_INVALID)
        cwd_norm = ntpath.normpath(cwd.replace("/", "\\"))
        cdrive, crest = ntpath.splitdrive(cwd_norm)
        abs_drive = cdrive
        comps = [c for c in crest.split("\\") if c] + [c for c in rest.split("\\") if c]

    shortname = False
    clean = []
    for comp in comps:
        if comp == ".":
            continue
        problem = _component_problem(comp)
        if problem:
            return fail(problem)
        if _SHORTNAME_RE.search(comp):
            shortname = True
        clean.append(comp)

    lower = tuple(c.lower() for c in clean)
    if not root.contains(abs_drive, lower):
        return fail(Reason.PATH_OUTSIDE_ROOT)
    rel_parts = tuple(clean[len(root.parts):])
    if not rel_parts:
        return fail(Reason.PATH_IS_ROOT)
    abs_path = abs_drive.upper() + "\\" + "\\".join(clean)
    return PathAnalysis(None, shortname, abs_path, rel_parts, tuple(c.lower() for c in rel_parts))


def is_protected(rel_lower: tuple) -> bool:
    if rel_lower in common.PROTECTED_FILES:
        return True
    return any(rel_lower[:len(prefix)] == prefix for prefix in common.PROTECTED_PREFIXES)


def root_chain(root: RootInfo) -> list:
    """Drive root, every ancestor of the trusted root, and the root itself."""
    drive, rest = ntpath.splitdrive(root.path)
    current = drive.upper()
    chain = [current + "\\"]
    for part in (p for p in rest.split("\\") if p):
        current = current + "\\" + part
        chain.append(current)
    return chain


def check_reparse(root: RootInfo, rel_parts: tuple, fs):
    """Check the drive root, all ancestors of the root and the root itself
    (each must exist, be a directory and not be a reparse point), then each
    existing component below the root; stop at the first missing one (that
    component's parent is the nearest existing directory).
    Returns a reason code or None."""
    current = root.path
    try:
        for item in root_chain(root):
            attrs = fs.lstat_attributes(item)
            if attrs is None or not attrs & FILE_ATTRIBUTE_DIRECTORY:
                return Reason.PATH_FS_ERROR
            if attrs & FILE_ATTRIBUTE_REPARSE_POINT:
                return Reason.PATH_REPARSE
        for index, comp in enumerate(rel_parts):
            current = current + "\\" + comp
            attrs = fs.lstat_attributes(current)
            if attrs is None:
                return None
            if attrs & FILE_ATTRIBUTE_REPARSE_POINT:
                return Reason.PATH_REPARSE
            is_last = index == len(rel_parts) - 1
            if is_last and attrs & FILE_ATTRIBUTE_DIRECTORY:
                return Reason.PATH_IS_DIRECTORY
            if not is_last and not attrs & FILE_ATTRIBUTE_DIRECTORY:
                return Reason.PATH_INVALID
    except FileSystemError:
        return Reason.PATH_FS_ERROR
    return None


# ---------------------------------------------------------------- authorization

@dataclass(frozen=True)
class Authorization:
    work_package: str
    root: RootInfo
    operations: frozenset
    paths: tuple  # validated patterns, lower-case segments
    not_before: datetime | None
    expires: datetime


def _parse_time(value):
    if not isinstance(value, str) or not value:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    try:
        moment = datetime.fromisoformat(value)
    except ValueError:
        raise AuthorizationError(Reason.AUTH_MALFORMED) from None
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    return moment


def validate_pattern(pattern) -> tuple:
    """Pattern rules: relative, '/' separated, segments may use '*' only,
    '**' allowed only as the final segment (any descendant). No '.', '..',
    drive, backslash, '?', '[ ]' or empty segments."""
    if not isinstance(pattern, str) or not pattern or pattern.startswith("/"):
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    segments = pattern.split("/")
    for index, seg in enumerate(segments):
        if not seg or seg in (".", "..") or any(ch in _SEGMENT_FORBIDDEN for ch in seg):
            raise AuthorizationError(Reason.AUTH_MALFORMED)
        if "**" in seg and (seg != "**" or index != len(segments) - 1):
            raise AuthorizationError(Reason.AUTH_MALFORMED)
        if seg != "**" and _component_problem(seg.replace("*", "x")):
            raise AuthorizationError(Reason.AUTH_MALFORMED)
    if segments == ["**"]:
        raise AuthorizationError(Reason.AUTH_MALFORMED)  # whole workspace is too broad
    return tuple(s.lower() for s in segments)


def pattern_matches(segments: tuple, rel_lower: tuple) -> bool:
    if segments and segments[-1] == "**":
        head = segments[:-1]
        if len(rel_lower) <= len(head):
            return False
        return all(fnmatch.fnmatchcase(c, s) for c, s in zip(rel_lower, head))
    if len(segments) != len(rel_lower):
        return False
    return all(fnmatch.fnmatchcase(c, s) for c, s in zip(rel_lower, segments))


def parse_authorization(data) -> Authorization:
    if not isinstance(data, dict) or set(data) - _AUTH_KEYS:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    for key in ("schema_version", "work_package", "root", "operations", "paths", "expires"):
        if key not in data:
            raise AuthorizationError(Reason.AUTH_MALFORMED)
    if data["schema_version"] != AUTH_SCHEMA_VERSION:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    wp = data["work_package"]
    if not is_valid_work_package(wp):
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    try:
        auth_root = RootInfo.from_path(data["root"])
    except ValueError:
        raise AuthorizationError(Reason.AUTH_MALFORMED) from None
    ops = data["operations"]
    if (not isinstance(ops, list) or not ops or not all(isinstance(o, str) for o in ops)
            or not set(ops) <= SUPPORTED_TOOLS):
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    paths = data["paths"]
    if not isinstance(paths, list) or not paths:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    patterns = tuple(validate_pattern(p) for p in paths)
    not_before = _parse_time(data["not_before"]) if data.get("not_before") is not None else None
    expires = _parse_time(data["expires"])
    if not_before is not None and expires <= not_before:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    return Authorization(wp, auth_root, frozenset(ops), patterns, not_before, expires)


def parse_authorization_bytes(raw: bytes) -> Authorization:
    if len(raw) > AUTH_MAX_BYTES:
        raise AuthorizationError(Reason.AUTH_MALFORMED)
    try:
        text = raw.decode("utf-8")
        if text.startswith("﻿"):
            text = text[1:]
        data = json.loads(text, object_pairs_hook=common._reject_duplicates,
                          parse_constant=common._reject_constant)
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise AuthorizationError(Reason.AUTH_MALFORMED) from None
    return parse_authorization(data)


def default_authorization_loader(root: RootInfo, fs):
    """Read <root>/governance/hook_authorization.json. Never creates it.
    The file and its directory must not be reparse points."""

    def load():
        directory = root.path + "\\" + AUTH_RELATIVE_PATH[0]
        path = directory + "\\" + AUTH_RELATIVE_PATH[1]
        try:
            for item in (directory, path):
                attrs = fs.lstat_attributes(item)
                if attrs is None:
                    raise AuthorizationError(Reason.AUTH_MISSING)
                if attrs & FILE_ATTRIBUTE_REPARSE_POINT:
                    raise AuthorizationError(Reason.AUTH_UNREADABLE)
        except FileSystemError:
            raise AuthorizationError(Reason.AUTH_UNREADABLE) from None
        try:
            with open(path, "rb") as handle:
                raw = handle.read(AUTH_MAX_BYTES + 1)
        except FileNotFoundError:
            raise AuthorizationError(Reason.AUTH_MISSING) from None
        except OSError:
            raise AuthorizationError(Reason.AUTH_UNREADABLE) from None
        return parse_authorization_bytes(raw)

    return load


def check_authorization(auth: Authorization, root: RootInfo, operation: str,
                        rel_lower: tuple, now: datetime):
    if auth.not_before is not None and now < auth.not_before:
        return Reason.AUTH_NOT_YET_VALID
    if now >= auth.expires:
        return Reason.AUTH_EXPIRED
    if not auth.root.same_as(root):
        return Reason.AUTH_ROOT_MISMATCH
    if operation not in auth.operations:
        return Reason.AUTH_OPERATION_DENIED
    if not any(pattern_matches(p, rel_lower) for p in auth.paths):
        return Reason.AUTH_PATH_NOT_ALLOWED
    return None


# ---------------------------------------------------------------- decision

def decide(event: dict, root: RootInfo, *, fs=None, load_authorization=None, now=None) -> Decision:
    tool = event["tool_name"]
    if tool not in SUPPORTED_TOOLS:
        return Decision(DENY, Reason.UNSUPPORTED_TOOL)
    file_path = common.require_str_field(event["tool_input"], "file_path")
    fs = fs if fs is not None else RealFileSystem()
    loader = load_authorization if load_authorization is not None else default_authorization_loader(root, fs)
    now = now if now is not None else datetime.now(timezone.utc)

    analysis = analyze_path(file_path, event["cwd"], root)
    if analysis.code:
        return Decision(DENY, analysis.code)
    if is_protected(analysis.rel_lower):
        return Decision(DENY, Reason.PATH_PROTECTED)
    if analysis.shortname:
        return Decision(DENY, Reason.PATH_SHORTNAME_SUSPECT)
    reparse = check_reparse(root, analysis.rel_parts, fs)
    if reparse:
        return Decision(DENY, reparse)
    try:
        auth = loader()
    except AuthorizationError as exc:
        return Decision(DENY, exc.code)
    if not isinstance(auth, Authorization):
        return Decision(DENY, Reason.AUTH_MALFORMED)
    problem = check_authorization(auth, root, tool, analysis.rel_lower, now)
    if problem:
        return Decision(DENY, problem)
    return Decision(NEUTRAL, Reason.H1_AUTHORIZED)


__all__ = [
    "Authorization", "AuthorizationError", "FileSystemError", "PathAnalysis", "RealFileSystem",
    "analyze_path", "check_authorization", "check_reparse", "decide", "default_authorization_loader", "root_chain",
    "is_protected", "parse_authorization", "parse_authorization_bytes", "pattern_matches",
    "validate_pattern", "HookInputError", "is_valid_work_package", "WORK_PACKAGE_MAX_CHARS",
]
