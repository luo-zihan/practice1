"""Developer self-tests for H5 (in memory: io.StringIO and mocks only;
nothing is written to evidence/ or anywhere else)."""

import io
import json
import os
import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import common  # noqa: E402
from as_hooks import h1_path_guard as h1  # noqa: E402
from as_hooks import h5_evidence as h5  # noqa: E402
from as_hooks.common import ASK, DENY, NEUTRAL, Decision, Reason, RootInfo  # noqa: E402

ROOT_PATH = r"C:\FakeHome\文件\工具\Automation Studio"
ROOT = RootInfo.from_path(ROOT_PATH)
NOW = datetime(2026, 12, 12, 4, 5, 6, 789000, tzinfo=timezone.utc)
SECRET = "FICTIONAL_SECRET_TOKEN_51ab"


def base(hook="H2", event="PreToolUse", tool="Bash", verdict=DENY, reason=Reason.SHELL_GIT_DANGEROUS):
    return common.build_evidence_record(hook, event, tool, Decision(verdict, reason))


def lines_of(size):
    """Complete content of exactly `size` bytes that ends with a newline."""
    return b"" if size <= 0 else b"x" * (size - 1) + b"\n"


class FakeLockFile:
    """In-memory stand-in for the evidence file and its one-byte lock.
    Short or failed writes really leave partial bytes in `data`.

    other_holds: failed lock attempts before the lock is free
    (None = held for ever by another process)."""

    def __init__(self, content=b"", other_holds=0, reparse=False, swapped=False, short_write=False,
                 write_error=None, partial_error=None, unlock_error=False):
        self.data = bytearray(content)
        self.other_holds = other_holds
        self.reparse = reparse
        self.swapped = swapped
        self.short_write = short_write
        self.write_error = write_error
        self.partial_error = partial_error
        self.unlock_error = unlock_error
        self.events = []
        self.paths = []
        self.flags = []
        self.clock = 0.0
        self.pos = None
        self.locked = False

    @property
    def opens(self):
        return len(self.paths)

    @property
    def writes(self):
        return sum(1 for e in self.events if e[0] == "write")

    def size(self):
        return len(self.data)

    def ops(self):
        return h5.LockOps(self.open, self.close, self.lseek, self.read, self.write, self.fstat, self.lstat,
                          self.locking, self.monotonic, self.sleep)

    def open(self, path, flags, mode):
        self.paths.append(path)
        self.flags.append(flags)
        self.events.append(("open",))
        return 7

    def close(self, fd):
        self.events.append(("close",))

    def lseek(self, fd, pos, how):
        self.pos = pos
        return pos

    def read(self, fd, n):
        self.events.append(("read", self.locked))
        return bytes(self.data[self.pos:self.pos + n])

    def locking(self, fd, mode, nbytes):
        if mode == h5._LK_NBLCK:
            if self.other_holds is None or self.other_holds > 0:
                if self.other_holds:
                    self.other_holds -= 1
                raise OSError("lock held by another process")
            self.locked = True
            self.events.append(("lock", self.pos, nbytes))
        elif mode == h5._LK_UNLCK:
            if self.unlock_error:
                raise OSError("unlock failed")
            self.locked = False
            self.events.append(("unlock", self.pos, nbytes))
        else:
            raise AssertionError("unexpected lock mode")

    def _stat(self, ino, attrs):
        return types.SimpleNamespace(st_dev=1, st_ino=ino, st_size=self.size(), st_file_attributes=attrs)

    def lstat(self, path):
        self.events.append(("check", self.locked))
        attrs = 0x20 | (common.FILE_ATTRIBUTE_REPARSE_POINT if self.reparse else 0)
        return self._stat(2 if self.swapped else 1, attrs)

    def fstat(self, fd):
        self.events.append(("size", self.locked))
        return self._stat(1, 0x20)

    def write(self, fd, data):
        self.events.append(("write", self.locked))
        if self.write_error is not None:
            raise self.write_error
        if self.partial_error is not None:
            self.data += data[:3]
            raise self.partial_error
        if self.short_write:
            self.data += data[:-1]
            return len(data) - 1
        self.data += data
        return len(data)

    def monotonic(self):
        return self.clock

    def sleep(self, seconds):
        self.events.append(("sleep",))
        self.clock += seconds


class RecordTests(unittest.TestCase):
    def test_whitelist_and_order(self):
        rec = h5.make_record(base(), work_package="AS-CLAUDE-G0-06-03", now=NOW)
        data = rec.as_dict()
        self.assertEqual(list(data), ["ts", "wp", "event", "hook", "tool", "decision", "reason"])
        self.assertEqual(data, {"ts": "2026-12-12T04:05:06.789000Z", "wp": "AS-CLAUDE-G0-06-03",
                                "event": "PreToolUse", "hook": "H2", "tool": "Bash",
                                "decision": "deny", "reason": "SHELL_GIT_DANGEROUS"})

    def test_jsonl_format(self):
        line = h5.to_jsonl(h5.make_record(base(), now=NOW))
        self.assertTrue(line.endswith("\n"))
        self.assertEqual(line.count("\n"), 1)
        self.assertEqual(line, line.encode("ascii").decode("ascii"))
        self.assertEqual(json.loads(line)["wp"], h5.UNASSIGNED)
        with self.assertRaises(h5.EvidenceError):
            h5.to_jsonl({"ts": "x"})

    def test_utc_time(self):
        taipei = datetime(2026, 12, 12, 12, 5, 6, tzinfo=timezone(timedelta(hours=8)))
        self.assertEqual(h5.make_record(base(), now=taipei).ts, "2026-12-12T04:05:06.000000Z")
        with self.assertRaises(h5.EvidenceError):
            h5.make_record(base(), now=datetime(2026, 12, 12, 4, 0))
        with self.assertRaises(h5.EvidenceError):
            h5.make_record(base(), now="2026-12-12T04:00:00Z")
        default = h5.make_record(base())
        self.assertTrue(default.ts.endswith("Z"))

    def test_all_decisions_and_hooks(self):
        for hook, event, tool, verdict, reason in (
                ("H1", "PreToolUse", "Write", DENY, Reason.PATH_PROTECTED),
                ("H2", "PreToolUse", "PowerShell", ASK, Reason.SHELL_NESTED_SHELL),
                ("H2", "PreToolUse", "Bash", NEUTRAL, Reason.SHELL_NO_FINDING),
                ("H4", "PostToolUse", "Edit", DENY, Reason.PY_SYNTAX_ERROR)):
            with self.subTest(hook=hook, verdict=verdict):
                rec = h5.make_record(base(hook, event, tool, verdict, reason), now=NOW)
                self.assertEqual((rec.hook, rec.decision, rec.reason), (hook, verdict, reason))

    def test_invalid_fields_and_types(self):
        good = h5.make_record(base(), now=NOW).as_dict()
        invalid = [
            dict(good, event="Stop"), dict(good, hook="H6"), dict(good, hook="H5"), dict(good, tool="Read"),
            dict(good, decision="allow"), dict(good, reason="free text reason"), dict(good, reason=5),
            dict(good, ts="2026-12-12 04:05:06"), dict(good, wp="as-lower"), dict(good, wp="AS-X\nY"),
            dict(good, wp=7),
        ]
        for data in invalid:
            with self.subTest(data={k: v for k, v in data.items() if good.get(k) != v}):
                with self.assertRaises(h5.EvidenceError):
                    h5.EvidenceRecord(**data)
        with self.assertRaises(h5.EvidenceError):
            h5.make_record(base(), work_package="G0-06-03", now=NOW)

    def test_rejects_extra_missing_or_non_string_base_fields(self):
        b = base()
        for bad in (dict(b, command="git push " + SECRET), dict(b, tool_input={"command": SECRET}),
                    dict(b, content=SECRET), dict(b, env={"TOKEN": SECRET}), dict(b, message=SECRET),
                    {k: v for k, v in b.items() if k != "reason"}, dict(b, reason=None),
                    dict(b, tool=["Bash"]), "not a dict", None):
            with self.subTest(bad=str(bad)[:40]):
                with self.assertRaises(h5.EvidenceError):
                    h5.make_record(bad, now=NOW)

    def test_sensitive_free_text_never_reaches_output(self):
        for field in ("reason", "event", "tool", "hook", "decision"):
            with self.subTest(field=field):
                with self.assertRaises(h5.EvidenceError) as ctx:
                    h5.make_record(dict(base(), **{field: SECRET}), now=NOW)
                self.assertNotIn(SECRET, str(ctx.exception))
        stream = io.StringIO()
        sink = h5.StreamEvidenceSink(stream, clock=lambda: NOW)
        with self.assertRaises(h5.EvidenceError):
            sink.record(dict(base(), command="rm -rf " + SECRET))
        self.assertEqual(stream.getvalue(), "")


class PathMinimisationTests(unittest.TestCase):
    def test_path_omitted_by_default(self):
        self.assertNotIn("path", h5.make_record(base(), now=NOW).as_dict())

    def test_valid_relative_and_outside(self):
        self.assertEqual(h5.make_record(base(), now=NOW, path="specs/設計 文件.md").as_dict()["path"], "specs/設計 文件.md")
        self.assertEqual(h5.make_record(base(), now=NOW, path=h5.OUTSIDE).path, "<outside>")

    def test_rejects_unvalidated_paths(self):
        for bad in ("C:/Users/x.md", r"C:\Users\x.md", r"\\server\share\x", "/abs/x", "../x", "a/../b",
                    "a//b", "a/./b", "a\\b", "a:b", "x.md.", "x.md ", "a\nb", "", "a/" * 200 + "x", 5, "<inside>"):
            with self.subTest(bad=str(bad)[:30]):
                with self.assertRaises(h5.EvidenceError):
                    h5.make_record(base(), now=NOW, path=bad)

    def test_minimal_path_from_analysis(self):
        inside = h1.analyze_path(ROOT_PATH + r"\specs\a.md", ROOT_PATH, ROOT)
        self.assertEqual(h5.minimal_path(inside), "specs/a.md")
        outside = h1.analyze_path(r"C:\Users\other\secret.md", ROOT_PATH, ROOT)
        self.assertEqual(h5.minimal_path(outside), h5.OUTSIDE)
        unc = h1.analyze_path(r"\\server\share\x.md", ROOT_PATH, ROOT)
        self.assertIsNone(h5.minimal_path(unc))
        self.assertIsNone(h5.minimal_path(r"C:\raw\string.md"))


class SinkTests(unittest.TestCase):
    def test_memory_append(self):
        stream = io.StringIO()
        sink = h5.StreamEvidenceSink(stream, work_package="AS-CLAUDE-G0-06-03", clock=lambda: NOW)
        sink.record(base())
        sink.record(base(verdict=NEUTRAL, reason=Reason.SHELL_NO_FINDING))
        lines = stream.getvalue().splitlines()
        self.assertEqual(len(lines), 2)
        self.assertEqual([json.loads(x)["decision"] for x in lines], ["deny", "neutral"])

    def test_invalid_sink_configuration(self):
        with self.assertRaises(h5.EvidenceError):
            h5.StreamEvidenceSink(io.StringIO(), work_package="bad id")

    def test_mocked_write_failure(self):
        stream = mock.Mock()
        stream.write.side_effect = OSError("simulated " + SECRET)
        sink = h5.StreamEvidenceSink(stream, clock=lambda: NOW)
        with self.assertRaises(h5.EvidenceError) as ctx:
            sink.record(base())
        self.assertNotIn(SECRET, str(ctx.exception))
        flushing = mock.Mock()
        flushing.flush.side_effect = ValueError("closed")
        with self.assertRaises(h5.EvidenceError):
            h5.StreamEvidenceSink(flushing, clock=lambda: NOW).record(base())

    def test_default_sinks_write_nothing(self):
        with mock.patch("builtins.open") as opened:
            self.assertIsNone(h5.NullEvidenceSink().record(base()))
            self.assertIsNone(common.EvidenceSink().record(base()))
            self.assertIsNone(h5.NullEvidenceSink().record({"anything": SECRET}))
            opened.assert_not_called()

    def test_stage2_file_output_enabled(self):
        """Stage 2 of AS-G0-06-04B-05: master switch on by hand. The per-instance
        enabled flag is still required; nothing is opened or written here."""
        self.assertIs(h5.FILE_OUTPUT_ENABLED, True)
        self.assertTrue(h5.FileEvidenceSink(ROOT, h5.EVIDENCE_FILE, enabled=True).active)
        sink = h5.FileEvidenceSink(ROOT, h5.EVIDENCE_FILE, enabled=False)
        self.assertFalse(sink.active)
        with mock.patch("builtins.open") as opened, mock.patch("os.open") as os_open:
            with self.assertRaises(h5.EvidenceError):
                sink.record(base())
            opened.assert_not_called()
            os_open.assert_not_called()

    def test_file_sink_master_switch_off(self):
        with mock.patch.object(h5, "FILE_OUTPUT_ENABLED", False):
            for enabled in (False, True):
                with self.subTest(enabled=enabled):
                    sink = h5.FileEvidenceSink(ROOT, h5.EVIDENCE_FILE, enabled=enabled)
                    self.assertFalse(sink.active)
                    with mock.patch("builtins.open") as opened, mock.patch("os.open") as os_open:
                        with self.assertRaises(h5.EvidenceError):
                            sink.record(base())
                        opened.assert_not_called()
                        os_open.assert_not_called()

    def test_file_sink_target_validation(self):
        for bad in ("hooks.jsonl", "specs/hooks.jsonl", "evidence/hooks.txt", "evidence/../x.jsonl",
                    "evidence/nul.jsonl", "<outside>", r"evidence\hooks.jsonl", "C:/evidence/x.jsonl",
                    "evidence/hooks.jsonl", "evidence/raw/other.jsonl", "evidence/raw/hook_events.jsonl.",
                    r"evidence\raw\hook_events.jsonl", None):
            with self.subTest(bad=bad):
                with self.assertRaises(h5.EvidenceError):
                    h5.FileEvidenceSink(ROOT, bad)

    def _enabled_sink(self, fs_entries=None, size=0, lock_file=None):
        dirs = ["C:\\", r"C:\FakeHome", r"C:\FakeHome\文件", r"C:\FakeHome\文件\工具", ROOT_PATH,
                ROOT_PATH + r"\evidence", ROOT_PATH + r"\evidence\raw"]
        table = {p.lower(): common.FILE_ATTRIBUTE_DIRECTORY for p in dirs}
        table.update({k.lower(): v for k, v in (fs_entries or {}).items()})

        class FS:
            def lstat_attributes(self, path):
                return table.get(path.lower())

        lock_file = lock_file if lock_file is not None else FakeLockFile(lines_of(size))
        sink = h5.FileEvidenceSink(ROOT, work_package="AS-CLAUDE-G0-06-04A", clock=lambda: NOW, fs=FS(),
                                   enabled=True, lock_ops=lock_file.ops())
        return sink, lock_file, table

    def test_enabled_file_sink_with_mocks_only(self):
        """Enabled state pinned explicitly (independent of the stage switch); in-memory file only."""
        with mock.patch.object(h5, "FILE_OUTPUT_ENABLED", True):
            with mock.patch("builtins.open") as opened, mock.patch("os.open") as os_open:
                sink, lock_file, _ = self._enabled_sink()
                self.assertTrue(sink.active)
                sink.record(base())
                opened.assert_not_called()
                os_open.assert_not_called()
        self.assertEqual(lock_file.paths, [ROOT_PATH + r"\evidence\raw\hook_events.jsonl"])
        line = bytes(lock_file.data).decode("ascii")
        self.assertEqual(line.count("\n"), 1)
        self.assertEqual(set(json.loads(line)), set(h5.FIELDS))
        self.assertNotIn(SECRET, line)

    def test_enabled_file_sink_safety_checks(self):
        with mock.patch.object(h5, "FILE_OUTPUT_ENABLED", True):
            cases = {
                "size": dict(size=h5.MAX_EVIDENCE_FILE_BYTES),
                "raw_missing": dict(fs_entries={ROOT_PATH + r"\evidence\raw": None}),
                "raw_reparse": dict(fs_entries={ROOT_PATH + r"\evidence\raw": common.FILE_ATTRIBUTE_DIRECTORY | common.FILE_ATTRIBUTE_REPARSE_POINT}),
                "ancestor_reparse": dict(fs_entries={r"C:\FakeHome": common.FILE_ATTRIBUTE_DIRECTORY | common.FILE_ATTRIBUTE_REPARSE_POINT}),
                "target_reparse": dict(fs_entries={ROOT_PATH + r"\evidence\raw\hook_events.jsonl": 0x20 | common.FILE_ATTRIBUTE_REPARSE_POINT}),
            }
            for name, kwargs in cases.items():
                with self.subTest(case=name):
                    sink, lock_file, _ = self._enabled_sink(**kwargs)
                    with self.assertRaises(h5.EvidenceError):
                        sink.record(base())
                    self.assertEqual(lock_file.writes, 0)
            sink, _, _ = self._enabled_sink(lock_file=FakeLockFile(write_error=OSError("disk " + SECRET)))
            with self.assertRaises(h5.EvidenceError) as ctx:
                sink.record(base())
            self.assertNotIn(SECRET, str(ctx.exception))
            sink, lock_file, _ = self._enabled_sink()
            with self.assertRaises(h5.EvidenceError):
                sink.record(dict(base(), command="git push " + SECRET))
            self.assertEqual(lock_file.opens, 0)

    def test_enabled_flag_alone_is_not_enough(self):
        with mock.patch.object(h5, "FILE_OUTPUT_ENABLED", False):
            sink, lock_file, _ = self._enabled_sink()
            self.assertFalse(sink.active)
            with self.assertRaises(h5.EvidenceError):
                sink.record(base())
        self.assertEqual(lock_file.opens, 0)
        with mock.patch.object(h5, "FILE_OUTPUT_ENABLED", True):
            disabled = h5.FileEvidenceSink(ROOT, h5.EVIDENCE_FILE, enabled=False)
            self.assertFalse(disabled.active)
            with self.assertRaises(h5.EvidenceError):
                disabled.record(base())

    def test_sink_failure_does_not_change_decision(self):
        decision = Decision(DENY, Reason.SHELL_GIT_DANGEROUS)
        before = common.render(decision, "H2")
        stream = mock.Mock()
        stream.write.side_effect = OSError("disk full")
        with self.assertRaises(h5.EvidenceError):
            h5.StreamEvidenceSink(stream, clock=lambda: NOW).record(
                common.build_evidence_record("H2", "PreToolUse", "Bash", decision))
        self.assertEqual(common.render(decision, "H2"), before)
        self.assertEqual(decision.verdict, DENY)


LINE = b'{"x":1}\n'


class LockedAppendTests(unittest.TestCase):
    """AS-G0-06-04B-05-02: bounded lock; size check, tail check and append in
    one lock region; fakes only, independent of FILE_OUTPUT_ENABLED."""

    def append(self, fake, data=LINE, limit=h5.MAX_EVIDENCE_FILE_BYTES):
        h5.locked_append(r"C:\x\hook_events.jsonl", data, limit, fake.ops())

    def test_open_flags_never_truncate(self):
        fake = FakeLockFile()
        self.append(fake)
        flags = fake.flags[0]
        self.assertTrue(flags & os.O_APPEND and flags & os.O_CREAT and flags & os.O_RDWR)
        self.assertFalse(flags & os.O_TRUNC)
        self.assertEqual(bytes(fake.data), LINE)

    def test_check_size_tail_and_write_inside_one_lock_region(self):
        fake = FakeLockFile(lines_of(10))
        self.append(fake)
        self.assertEqual([e[0] for e in fake.events],
                         ["open", "lock", "check", "size", "read", "write", "unlock", "close"])
        self.assertTrue(all(e[1] for e in fake.events if e[0] in ("check", "size", "read", "write")))
        self.assertEqual(fake.events[1], ("lock", h5.LOCK_OFFSET, 1))
        self.assertEqual(fake.events[6], ("unlock", h5.LOCK_OFFSET, 1))
        self.assertEqual(bytes(fake.data), lines_of(10) + LINE)

    def test_lock_offset_beyond_data(self):
        self.assertGreater(h5.LOCK_OFFSET, 2 * h5.MAX_EVIDENCE_FILE_BYTES)
        self.assertLess(h5.LOCK_OFFSET, 2 ** 31)

    def test_waits_then_succeeds(self):
        fake = FakeLockFile(other_holds=3)
        self.append(fake)
        self.assertEqual(sum(1 for e in fake.events if e[0] == "sleep"), 3)
        self.assertEqual(fake.writes, 1)

    def test_lock_timeout_is_bounded_and_keeps_data(self):
        original = lines_of(100)
        fake = FakeLockFile(original, other_holds=None)
        with self.assertRaises(h5.EvidenceError) as ctx:
            self.append(fake)
        self.assertEqual(str(ctx.exception), "evidence lock timed out")
        sleeps = sum(1 for e in fake.events if e[0] == "sleep")
        expected = h5.LOCK_TIMEOUT_SECONDS / h5.LOCK_RETRY_SECONDS
        self.assertTrue(expected - 1 <= sleeps <= expected + 1)
        self.assertEqual((fake.writes, bytes(fake.data)), (0, original))
        self.assertEqual(fake.events[-1], ("close",))

    def test_size_limit_checked_inside_lock(self):
        limit = 1000
        exact = FakeLockFile(lines_of(limit - len(LINE)))
        self.append(exact, limit=limit)
        self.assertEqual(exact.size(), limit)
        over = FakeLockFile(lines_of(limit - len(LINE) + 1))
        with self.assertRaises(h5.EvidenceError):
            self.append(over, limit=limit)
        self.assertEqual(over.writes, 0)
        self.assertIn(("size", True), over.events)
        self.assertEqual([e[0] for e in over.events][-2:], ["unlock", "close"])

    def test_simulated_race_cannot_exceed_limit(self):
        """Two writers share one file; the second re-checks the size under the lock."""
        limit = 2 * len(LINE) - 1
        shared = FakeLockFile()
        self.append(shared, limit=limit)
        with self.assertRaises(h5.EvidenceError):
            self.append(shared, limit=limit)
        self.assertEqual(bytes(shared.data), LINE)

    def test_short_write_leaves_partial_bytes_and_blocks_further_appends(self):
        original = lines_of(20)
        fake = FakeLockFile(original, short_write=True)
        with self.assertRaises(h5.EvidenceError) as ctx:
            self.append(fake)
        self.assertEqual(str(ctx.exception), "evidence write was incomplete")
        self.assertEqual(bytes(fake.data), original + LINE[:-1])  # partial bytes really remain
        fake.short_write = False
        before = bytes(fake.data)
        with self.assertRaises(h5.EvidenceError) as ctx:
            self.append(fake)
        self.assertEqual(str(ctx.exception), "evidence file ends with an incomplete record")
        self.assertEqual(bytes(fake.data), before)  # not extended, truncated or rewritten
        self.assertEqual([e[0] for e in fake.events][-2:], ["unlock", "close"])

    def test_partial_write_then_error_blocks_further_appends(self):
        original = lines_of(30)
        fake = FakeLockFile(original, partial_error=OSError("disk full"))
        with self.assertRaises(OSError):
            self.append(fake)
        self.assertEqual(bytes(fake.data), original + LINE[:3])
        fake.partial_error = None
        with self.assertRaises(h5.EvidenceError):
            self.append(fake)
        self.assertEqual(bytes(fake.data), original + LINE[:3])

    def test_foreign_incomplete_tail_is_never_extended(self):
        fake = FakeLockFile(b'{"a":1}')
        with self.assertRaises(h5.EvidenceError):
            self.append(fake)
        self.assertEqual((bytes(fake.data), fake.writes), (b'{"a":1}', 0))

    def test_reparse_and_swapped_file(self):
        for name, fake in (("reparse", FakeLockFile(reparse=True)), ("swapped", FakeLockFile(swapped=True))):
            with self.subTest(case=name):
                with self.assertRaises(h5.EvidenceError):
                    self.append(fake)
                self.assertEqual(fake.writes, 0)
                self.assertEqual([e[0] for e in fake.events][-2:], ["unlock", "close"])

    def test_rejects_non_line_data(self):
        for bad in ("text\n", b"no newline", b"two\nlines\n", None):
            with self.subTest(bad=bad):
                fake = FakeLockFile()
                with self.assertRaises(h5.EvidenceError):
                    self.append(fake, data=bad)
                self.assertEqual(fake.opens, 0)

    def test_lock_unavailable_without_msvcrt(self):
        with mock.patch.object(h5, "_msvcrt", None):
            with self.assertRaises(h5.EvidenceError):
                h5.real_lock_ops()

    def test_unlock_failure_still_closes(self):
        fake = FakeLockFile(unlock_error=True)
        self.append(fake)
        self.assertEqual(fake.writes, 1)
        self.assertEqual(fake.events[-1], ("close",))


class WorkPackageRuleTests(unittest.TestCase):
    """H5 uses exactly the H1 rule (fullmatch, <= 64 characters incl. "AS-")."""

    def test_same_rule_as_h1(self):
        values = ["AS-CLAUDE-G0-06-04B", "AS-1", "AS-" + "A" * 61, "AS-" + "A" * 62, "AS-X\n", "AS-X\r",
                  "AS-X\x00", "AS-X\t", "as-x", "AS--X", "AS-", "\uff21S-1", "", None, 7]
        for wp in values:
            with self.subTest(wp=repr(wp)):
                if h1.is_valid_work_package(wp):
                    self.assertEqual(h5._check_work_package(wp), wp)
                else:
                    with self.assertRaises(h5.EvidenceError):
                        h5._check_work_package(wp)
        self.assertTrue(h1.is_valid_work_package("AS-" + "A" * 61))
        self.assertFalse(h1.is_valid_work_package("AS-" + "A" * 62))
        self.assertEqual(h5._check_work_package(h5.UNASSIGNED), h5.UNASSIGNED)

    def test_trailing_newline_rejected_everywhere(self):
        for wp in ("AS-CLAUDE-G0-06-04B\n", "AS-CLAUDE-G0-06-04B\r\n"):
            with self.subTest(wp=repr(wp)):
                with self.assertRaises(h5.EvidenceError):
                    h5.make_record(base(), work_package=wp, now=NOW)
                with self.assertRaises(h5.EvidenceError):
                    h5.StreamEvidenceSink(io.StringIO(), work_package=wp)
                with self.assertRaises(h5.EvidenceError):
                    h5.FileEvidenceSink(ROOT, work_package=wp)


if __name__ == "__main__":
    unittest.main()
