"""H5: minimal engineering evidence records (JSONL).

Whitelisted fields only:
    ts, wp, event, hook, tool, decision, reason  [+ optional path]

* ts        UTC, ISO 8601 with "Z".
* wp        work package id (h1_path_guard.is_valid_work_package: fullmatch,
            at most 64 characters including "AS-") injected by the caller, or
            the fixed value "UNASSIGNED". The entry point takes it only from a
            parsed, in-window, root-matching authorization file. Never read
            from STATUS.md, environment variables or free text. A recorded id
            is evidence only and never grants any permission.
* path      omitted by default. When given it must be a validated workspace
            relative path ("a/b.py") or the fixed category "<outside>".

Never stored: raw command, tool_input, file content, credentials,
environment variables or any free text. Every value is validated against a
closed set or a strict pattern; anything else raises EvidenceError.

Sinks:
* NullEvidenceSink   default, writes nothing.
* StreamEvidenceSink writes JSONL lines to a provided text stream
                     (tests use io.StringIO).
* FileEvidenceSink   controlled file output. ON since stage 2 of
                     AS-G0-06-04B-05 (FILE_OUTPUT_ENABLED is True); the
                     instance must also be created with enabled=True. The
                     only permitted target is evidence/raw/hook_events.jsonl
                     (ignored by .gitignore, protected from Edit/Write by H1).
                     The size check, the tail check and the append run inside
                     one bounded cross-process lock.

"append-only" means the file is opened with O_APPEND and never truncated.
It does NOT provide tamper resistance. A sink failure never changes a hook
decision: the entry point swallows sink exceptions.
"""

from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from . import common
from . import h1_path_guard as h1
from .common import Reason, RootInfo, VERDICTS

try:  # Windows only; without msvcrt the file sink refuses to write
    import msvcrt as _msvcrt
except ImportError:  # pragma: no cover - non-Windows platforms
    _msvcrt = None

UNASSIGNED = "UNASSIGNED"
FIELDS = ("ts", "wp", "event", "hook", "tool", "decision", "reason")
BASE_FIELDS = frozenset({"hook", "event", "tool", "decision", "reason"})
ALLOWED_HOOKS = frozenset({"H1", "H2", "H4"})
ALLOWED_EVENTS = frozenset(common.SUPPORTED_EVENTS)
ALLOWED_TOOLS = frozenset(common.KNOWN_TOOLS | {"<other>"})
OUTSIDE = "<outside>"
MAX_PATH_CHARS = 260
FILE_OUTPUT_ENABLED = True  # stage 2 of AS-G0-06-04B-05: ON by hand after 174/174 regression and T01-T06 physical tests; False stops recording
EVIDENCE_FILE = "evidence/raw/hook_events.jsonl"  # the only permitted file target
MAX_EVIDENCE_FILE_BYTES = 5 * 1024 * 1024  # stop recording beyond this size (no rotation)
LOCK_OFFSET = 0x7FFFFFF0  # the locked byte lies far beyond any record data (data <= 5 MiB)
LOCK_TIMEOUT_SECONDS = 2.0  # bounded wait; hook timeouts are 15 s (Pre) / 30 s (Post)
LOCK_RETRY_SECONDS = 0.05

_PATH_FORBIDDEN = set('\\:*?"<>|')
_OPEN_FLAGS = (os.O_RDWR | os.O_APPEND | os.O_CREAT
               | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOINHERIT", 0))  # never O_TRUNC
_LK_UNLCK = getattr(_msvcrt, "LK_UNLCK", 0)
_LK_NBLCK = getattr(_msvcrt, "LK_NBLCK", 2)


class EvidenceError(Exception):
    """Invalid evidence data or sink failure. Message is fixed text only."""


def _check_work_package(wp):
    if wp == UNASSIGNED:
        return wp
    if not h1.is_valid_work_package(wp):
        raise EvidenceError("invalid work package id")
    return wp


def _format_ts(moment) -> str:
    if not isinstance(moment, datetime) or moment.tzinfo is None or moment.utcoffset() is None:
        raise EvidenceError("timestamp must be timezone-aware")
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def validate_relative_path(path) -> str:
    """Accept '<outside>' or a workspace-relative 'a/b' path only."""
    if path == OUTSIDE:
        return path
    if not isinstance(path, str) or not path or len(path) > MAX_PATH_CHARS:
        raise EvidenceError("invalid path")
    if path.startswith("/") or any(ord(ch) < 32 for ch in path) or any(ch in _PATH_FORBIDDEN for ch in path):
        raise EvidenceError("invalid path")
    for part in path.split("/"):
        if part in ("", ".", "..") or part != part.rstrip(". "):
            raise EvidenceError("invalid path")
    return path


def minimal_path(analysis) -> str | None:
    """Reduce an H1 PathAnalysis to the minimal path value (or None)."""
    if not isinstance(analysis, h1.PathAnalysis):
        return None
    if analysis.code == Reason.PATH_OUTSIDE_ROOT:
        return OUTSIDE
    if analysis.code is None and analysis.rel_parts:
        try:
            return validate_relative_path("/".join(analysis.rel_parts))
        except EvidenceError:
            return None
    return None


@dataclass(frozen=True)
class EvidenceRecord:
    ts: str
    wp: str
    event: str
    hook: str
    tool: str
    decision: str
    reason: str
    path: str | None = None

    def __post_init__(self):
        if not isinstance(self.ts, str) or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z", self.ts):
            raise EvidenceError("invalid timestamp")
        _check_work_package(self.wp)
        if self.event not in ALLOWED_EVENTS:
            raise EvidenceError("invalid event")
        if self.hook not in ALLOWED_HOOKS:
            raise EvidenceError("invalid hook")
        if self.tool not in ALLOWED_TOOLS:
            raise EvidenceError("invalid tool")
        if self.decision not in VERDICTS:
            raise EvidenceError("invalid decision")
        if not isinstance(self.reason, str) or self.reason not in common.REASON_MESSAGES:
            raise EvidenceError("invalid reason code")
        if self.path is not None:
            validate_relative_path(self.path)

    def as_dict(self) -> dict:
        data = {name: getattr(self, name) for name in FIELDS}
        if self.path is not None:
            data["path"] = self.path
        return data


def make_record(base, *, work_package=UNASSIGNED, now=None, path=None) -> EvidenceRecord:
    """Build a record from common.build_evidence_record() output only."""
    if not isinstance(base, dict) or set(base) != BASE_FIELDS:
        raise EvidenceError("unexpected evidence fields")
    for value in base.values():
        if not isinstance(value, str):
            raise EvidenceError("invalid field type")
    moment = now if now is not None else datetime.now(timezone.utc)
    return EvidenceRecord(
        ts=_format_ts(moment), wp=_check_work_package(work_package), event=base["event"],
        hook=base["hook"], tool=base["tool"], decision=base["decision"], reason=base["reason"],
        path=path,
    )


def to_jsonl(record: EvidenceRecord) -> str:
    if not isinstance(record, EvidenceRecord):
        raise EvidenceError("not an evidence record")
    return json.dumps(record.as_dict(), ensure_ascii=True, separators=(",", ":")) + "\n"


class NullEvidenceSink(common.EvidenceSink):
    """Default sink: records nothing, writes nothing."""

    def record(self, record) -> None:
        return None


class StreamEvidenceSink(common.EvidenceSink):
    """Append JSONL lines to a caller-provided text stream."""

    def __init__(self, stream, work_package=UNASSIGNED, clock=None):
        self._stream = stream
        self._wp = _check_work_package(work_package)
        self._clock = clock if clock is not None else (lambda: datetime.now(timezone.utc))

    def record(self, record) -> None:
        line = to_jsonl(make_record(record, work_package=self._wp, now=self._clock()))
        try:
            self._stream.write(line)
            flush = getattr(self._stream, "flush", None)
            if flush is not None:
                flush()
        except Exception:
            raise EvidenceError("evidence write failed") from None


@dataclass(frozen=True)
class LockOps:
    """OS primitives used by locked_append. Tests pass fakes."""
    open: object
    close: object
    lseek: object
    read: object
    write: object
    fstat: object
    lstat: object
    locking: object
    monotonic: object
    sleep: object


def real_lock_ops() -> LockOps:
    if _msvcrt is None:
        raise EvidenceError("evidence lock is unavailable")
    return LockOps(os.open, os.close, os.lseek, os.read, os.write, os.fstat, os.lstat,
                   _msvcrt.locking, time.monotonic, time.sleep)


def _release(ops: LockOps, fd) -> None:
    try:
        ops.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
        ops.locking(fd, _LK_UNLCK, 1)
    except OSError:
        pass  # closing the descriptor releases the lock as well


def locked_append(path: str, data: bytes, max_bytes: int, ops: LockOps) -> None:
    """Append one JSONL record under a bounded cross-process lock.

    * opened with O_RDWR|O_APPEND|O_CREAT, never O_TRUNC: existing records
      are never overwritten or truncated;
    * the lock is one byte at LOCK_OFFSET, beyond any data, taken with
      non-blocking msvcrt.locking and retried until LOCK_TIMEOUT_SECONDS;
    * inside the same lock region: the path must be a regular file without
      a reparse point and the same file as the open handle (volume serial
      and file index); the size limit is checked on the handle; a file that
      does not end with a newline (an earlier short or failed write left a
      partial record) is not appended to, so the damage is not extended;
      then the record is written;
    * nothing is ever truncated, rewritten, rotated or deleted here; a short
      write raises and leaves the partial bytes for a person to review.
    """
    if not isinstance(data, bytes) or not data.endswith(b"\n") or b"\n" in data[:-1]:
        raise EvidenceError("invalid evidence line")
    fd = ops.open(path, _OPEN_FLAGS, 0o644)
    try:
        deadline = ops.monotonic() + LOCK_TIMEOUT_SECONDS
        while True:
            ops.lseek(fd, LOCK_OFFSET, os.SEEK_SET)
            try:
                ops.locking(fd, _LK_NBLCK, 1)
                break
            except OSError:
                if ops.monotonic() >= deadline:
                    raise EvidenceError("evidence lock timed out") from None
                ops.sleep(LOCK_RETRY_SECONDS)
        try:
            link = ops.lstat(path)
            handle = ops.fstat(fd)
            attrs = getattr(link, "st_file_attributes", None)
            if attrs is None or attrs & (common.FILE_ATTRIBUTE_REPARSE_POINT | common.FILE_ATTRIBUTE_DIRECTORY):
                raise EvidenceError("evidence file is not a regular file")
            if (link.st_dev, link.st_ino) != (handle.st_dev, handle.st_ino):
                raise EvidenceError("evidence file changed during write")
            if handle.st_size + len(data) > max_bytes:
                raise EvidenceError("evidence file size limit reached")
            if handle.st_size > 0:
                ops.lseek(fd, handle.st_size - 1, os.SEEK_SET)
                if ops.read(fd, 1) != b"\n":
                    raise EvidenceError("evidence file ends with an incomplete record")
            if ops.write(fd, data) != len(data):
                raise EvidenceError("evidence write was incomplete")
        finally:
            _release(ops, fd)
    finally:
        ops.close(fd)


class FileEvidenceSink(common.EvidenceSink):
    """Controlled JSONL file output (ON since stage 2 of AS-G0-06-04B-05).

    record() refuses to write unless FILE_OUTPUT_ENABLED is True AND the
    instance was created with enabled=True. Then, for every record:
      * target is exactly <root>/evidence/raw/hook_events.jsonl;
      * drive root, root ancestors, root and every existing component are
        checked for reparse points (H1 check_reparse);
      * the evidence/raw directory must already exist (never created here);
      * size check, tail check and append run in one bounded lock region
        (locked_append); the file may not grow beyond MAX_EVIDENCE_FILE_BYTES;
      * only whitelisted fields are serialised.
    Failures raise EvidenceError with fixed text; the entry point turns that
    into a fixed stderr notice and never changes the decision.
    Remaining risks: a directory component can be swapped between the
    reparse check and open (TOCTOU); programs that ignore the lock (editors,
    other tools) can still modify or delete the file; no tamper resistance.
    """

    def __init__(self, root: RootInfo, relative_path: str = EVIDENCE_FILE, work_package=UNASSIGNED,
                 clock=None, fs=None, enabled=False, lock_ops=None):
        if not isinstance(relative_path, str) or relative_path.lower() != EVIDENCE_FILE:
            raise EvidenceError("evidence file must be evidence/raw/hook_events.jsonl")
        parts = EVIDENCE_FILE.split("/")
        analysis = h1.analyze_path(root.path + "\\" + "\\".join(parts), root.path, root)
        if analysis.code or analysis.shortname:
            raise EvidenceError("evidence file path is not acceptable")
        self._root = root
        self._analysis = analysis
        self._parent = root.path + "\\" + "\\".join(parts[:-1])
        self._wp = _check_work_package(work_package)
        self._clock = clock if clock is not None else (lambda: datetime.now(timezone.utc))
        self._fs = fs if fs is not None else h1.RealFileSystem()
        self._lock_ops = lock_ops
        self._enabled = bool(enabled)

    @property
    def active(self) -> bool:
        return FILE_OUTPUT_ENABLED and self._enabled

    def record(self, record) -> None:
        if not self.active:
            raise EvidenceError("file evidence output is not enabled")
        line = to_jsonl(make_record(record, work_package=self._wp, now=self._clock()))
        try:
            if h1.check_reparse(self._root, self._analysis.rel_parts, self._fs):
                raise EvidenceError("evidence file path failed reparse check")
            parent = self._fs.lstat_attributes(self._parent)
            if parent is None or not parent & common.FILE_ATTRIBUTE_DIRECTORY:
                raise EvidenceError("evidence directory is missing")
            ops = self._lock_ops if self._lock_ops is not None else real_lock_ops()
            locked_append(self._analysis.abs_path, line.encode("utf-8"), MAX_EVIDENCE_FILE_BYTES, ops)
        except EvidenceError:
            raise
        except Exception:
            raise EvidenceError("evidence write failed") from None
