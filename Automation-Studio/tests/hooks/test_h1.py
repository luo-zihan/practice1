"""Developer self-tests for H1 (fictional root, in-memory file system, mocks).

Reparse points are simulated through a fake attribute table. Real NTFS
junction behaviour is NOT verified by these tests.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import h1_path_guard as h1  # noqa: E402
from as_hooks.common import (  # noqa: E402
    ASK, DENY, NEUTRAL, VERDICTS, HookInputError, Reason, RootInfo,
    FILE_ATTRIBUTE_DIRECTORY as DIR, FILE_ATTRIBUTE_REPARSE_POINT as REPARSE,
)

ROOT_PATH = r"C:\FakeHome\文件\工具\Automation Studio"
ROOT = RootInfo.from_path(ROOT_PATH)
NOW = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
FILE = 0x20


ANCESTORS = ("C:\\", r"C:\FakeHome", r"C:\FakeHome\文件", r"C:\FakeHome\文件\工具")


class FakeFS:
    def __init__(self, entries=None, error_on=None):
        base = {a: DIR for a in ANCESTORS}
        base.update({
            ROOT_PATH: DIR,
            ROOT_PATH + r"\specs": DIR,
            ROOT_PATH + r"\tests": DIR,
            ROOT_PATH + r"\docs": DIR,
            ROOT_PATH + r"\docs\設計 文件": DIR,
            ROOT_PATH + r"\governance": DIR,
            ROOT_PATH + r"\specs\existing.md": FILE,
        })
        base.update(entries or {})
        self.table = {k.lower(): v for k, v in base.items()}
        self.error_on = (error_on or "").lower()
        self.calls = []

    def lstat_attributes(self, path):
        self.calls.append(path)
        if self.error_on and path.lower() == self.error_on:
            raise h1.FileSystemError("simulated")
        return self.table.get(path.lower())


def auth_data(**over):
    data = {
        "schema_version": "1",
        "work_package": "AS-CLAUDE-G0-06-02",
        "root": ROOT_PATH,
        "operations": ["Edit", "Write"],
        "paths": ["specs/*.md", "tests/unit/**", "docs/設計 文件/*.md"],
        "not_before": "2026-12-12T00:00:00+08:00",
        "expires": "2026-12-13T00:00:00+08:00",
    }
    data.update(over)
    return data


def loader_for(data):
    return lambda: h1.parse_authorization(data)


def run(path, tool="Write", cwd=ROOT_PATH, fs=None, data=None, loader=None, now=NOW):
    event = {"hook_event_name": "PreToolUse", "tool_name": tool,
             "tool_input": {"file_path": path, "content": "fictional"}, "cwd": cwd}
    return h1.decide(event, ROOT, fs=fs or FakeFS(),
                     load_authorization=loader or loader_for(data or auth_data()), now=now)


class AuthorizedPathTests(unittest.TestCase):
    def test_authorized_paths_are_neutral(self):
        cases = [
            ROOT_PATH + r"\specs\new.md",
            ROOT_PATH + r"\specs\existing.md",
            r"c:/fakehome/文件/工具/AUTOMATION STUDIO/SPECS/New.MD",
            ROOT_PATH + r"\docs\設計 文件\方案 一.md",
            ROOT_PATH + r"\tests\unit\deep\new_test.py",
            ROOT_PATH + r"\.\specs\dot.md",
            ROOT_PATH + r"\specs\console.md",
        ]
        for path in cases:
            with self.subTest(path=path):
                d = run(path)
                self.assertEqual((d.verdict, d.reason), (NEUTRAL, Reason.H1_AUTHORIZED))

    def test_relative_paths_resolve_against_cwd(self):
        self.assertEqual(run(r"specs\rel.md").verdict, NEUTRAL)
        self.assertEqual(run("unit/a.py", cwd=ROOT_PATH + r"\tests").verdict, NEUTRAL)
        self.assertEqual(run(r"..\x.md").reason, Reason.PATH_TRAVERSAL)
        self.assertEqual(run(r"specs\rel.md", cwd=r"C:\Windows").reason, Reason.PATH_INVALID)

    def test_edit_tool_supported(self):
        self.assertEqual(run(ROOT_PATH + r"\specs\existing.md", tool="Edit").verdict, NEUTRAL)


class BoundaryAndSyntaxTests(unittest.TestCase):
    def assertDeny(self, path, code, **kw):
        d = run(path, **kw)
        self.assertEqual((d.verdict, d.reason), (DENY, code), path)

    def test_unauthorized_write_in_workspace(self):
        self.assertDeny(ROOT_PATH + r"\src\other.py", Reason.AUTH_PATH_NOT_ALLOWED)
        self.assertDeny(ROOT_PATH + r"\specs\sub\a.md", Reason.AUTH_PATH_NOT_ALLOWED)
        self.assertDeny(ROOT_PATH + r"\specs\a.txt", Reason.AUTH_PATH_NOT_ALLOWED)
        self.assertDeny(ROOT_PATH + r"\tests\unit", Reason.AUTH_PATH_NOT_ALLOWED)

    def test_prefix_collision_and_outside(self):
        for path in (ROOT_PATH + r"2\specs\a.md", ROOT_PATH + r".bak\specs\a.md",
                     ROOT_PATH + r" Copy\specs\a.md", r"C:\Windows\System32\x.dll",
                     "D" + ROOT_PATH[1:] + r"\specs\a.md", r"C:\FakeHome\文件\工具\a.md"):
            with self.subTest(path=path):
                self.assertDeny(path, Reason.PATH_OUTSIDE_ROOT)

    def test_traversal(self):
        self.assertDeny(ROOT_PATH + r"\specs\..\..\outside.md", Reason.PATH_TRAVERSAL)
        self.assertDeny(ROOT_PATH + r"\specs\..\specs\a.md", Reason.PATH_TRAVERSAL)
        self.assertDeny("specs/../../x.md", Reason.PATH_TRAVERSAL)

    def test_unc_device_ads(self):
        cases = [
            (r"\\server\share\a.md", Reason.PATH_UNC),
            ("//server/share/a.md", Reason.PATH_UNC),
            ("\\\\?\\" + ROOT_PATH + r"\specs\a.md", Reason.PATH_DEVICE),
            (r"\\.\PhysicalDrive0", Reason.PATH_DEVICE),
            (r"\??\C:\x.md", Reason.PATH_DEVICE),
            (ROOT_PATH + r"\specs\a.md:hidden", Reason.PATH_ADS),
            (ROOT_PATH + r"\specs\a.md::$DATA", Reason.PATH_ADS),
            (r"C:specs\a.md", Reason.PATH_INVALID),
            (r"\specs\a.md", Reason.PATH_INVALID),
            (ROOT_PATH + r"\specs\a*.md", Reason.PATH_INVALID),
            (ROOT_PATH + "\\specs\\a\x01.md", Reason.PATH_INVALID),
            ("", Reason.PATH_INVALID),
            ("C:\\" + "a" * 5000, Reason.PATH_INVALID),
        ]
        for path, code in cases:
            with self.subTest(path=path[:60]):
                self.assertDeny(path, code)

    def test_trailing_dot_space_and_reserved(self):
        cases = [
            (r"\specs\a.md.", Reason.PATH_TRAILING_DOT_SPACE),
            (r"\specs\a.md ", Reason.PATH_TRAILING_DOT_SPACE),
            (r"\specs \a.md", Reason.PATH_TRAILING_DOT_SPACE),
            (r"\specs\CON", Reason.PATH_RESERVED_NAME),
            (r"\specs\nul.md", Reason.PATH_RESERVED_NAME),
            (r"\specs\COM1.md", Reason.PATH_RESERVED_NAME),
            (r"\specs\lpt9.md", Reason.PATH_RESERVED_NAME),
            (r"\specs\Aux .md", Reason.PATH_RESERVED_NAME),
            ("\\specs\\com\u00b9.md", Reason.PATH_RESERVED_NAME),
            (r"\specs\CONIN$", Reason.PATH_RESERVED_NAME),
        ]
        for suffix, code in cases:
            with self.subTest(suffix=suffix):
                self.assertDeny(ROOT_PATH + suffix, code)

    def test_short_name_suspect(self):
        # G0-06-04A: tightened from ask to deny; an 8.3 alias cannot be resolved safely.
        d = run(ROOT_PATH + r"\specs\NEWFIL~1.MD")
        self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_SHORTNAME_SUSPECT))
        self.assertDeny(ROOT_PATH + r"\CLAUDE~1.MD", Reason.PATH_SHORTNAME_SUSPECT)

    def test_root_itself(self):
        self.assertDeny(ROOT_PATH, Reason.PATH_IS_ROOT)
        self.assertDeny(ROOT_PATH + "\\", Reason.PATH_IS_ROOT)

    def test_unsupported_tool_and_missing_field(self):
        self.assertDeny(ROOT_PATH + r"\specs\a.md", Reason.UNSUPPORTED_TOOL, tool="Read")
        event = {"hook_event_name": "PreToolUse", "tool_name": "Write", "tool_input": {}, "cwd": ROOT_PATH}
        with self.assertRaises(HookInputError):
            h1.decide(event, ROOT, fs=FakeFS(), load_authorization=loader_for(auth_data()), now=NOW)
        event["tool_input"] = {"file_path": 123}
        with self.assertRaises(HookInputError):
            h1.decide(event, ROOT, fs=FakeFS(), load_authorization=loader_for(auth_data()), now=NOW)


class ProtectedFileTests(unittest.TestCase):
    def test_protected_even_when_pattern_would_allow(self):
        broad = auth_data(paths=["governance/**", "src/**", ".git/**", ".claude/**", "CLAUDE.md"])
        for rel in ("CLAUDE.md", "claude.MD", r"governance\APPROVAL_RECORD.md", r"governance\tool_trust.json",
                    r".claude\settings.json", r".claude\settings.local.json", r"governance\hook_authorization.json",
                    r"src\as_hooks\run.py", r"src\AS_HOOKS\new.py", r".git\config", r".claude\hooks\h.py"):
            with self.subTest(rel=rel):
                d = run(ROOT_PATH + "\\" + rel, data=broad)
                self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_PROTECTED))

    def test_protected_check_happens_before_authorization(self):
        def exploding_loader():
            raise AssertionError("loader must not be reached")
        d = run(ROOT_PATH + r"\CLAUDE.md", loader=exploding_loader)
        self.assertEqual(d.reason, Reason.PATH_PROTECTED)


class ReparseSimulationTests(unittest.TestCase):
    def test_reparse_points(self):
        cases = [
            ({ROOT_PATH: DIR | REPARSE}, r"\specs\a.md"),
            ({ROOT_PATH + r"\specs": DIR | REPARSE}, r"\specs\a.md"),
            ({ROOT_PATH + r"\specs": DIR | REPARSE}, r"\specs\new_under_link.md"),
            ({ROOT_PATH + r"\specs\existing.md": FILE | REPARSE}, r"\specs\existing.md"),
            ({ROOT_PATH + r"\docs\設計 文件": DIR | REPARSE}, r"\docs\設計 文件\x.md"),
        ]
        for entries, suffix in cases:
            with self.subTest(suffix=suffix, entries=list(entries)):
                d = run(ROOT_PATH + suffix, fs=FakeFS(entries))
                self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_REPARSE))

    def test_nearest_existing_parent_is_checked(self):
        fs = FakeFS()
        d = run(ROOT_PATH + r"\tests\unit\new\x.py", fs=fs)
        self.assertEqual(d.verdict, NEUTRAL)
        checked = [p.lower() for p in fs.calls]
        self.assertIn((ROOT_PATH + r"\tests").lower(), checked)
        self.assertIn((ROOT_PATH + r"\tests\unit").lower(), checked)
        self.assertNotIn((ROOT_PATH + r"\tests\unit\new").lower(), checked)

    def test_directory_file_and_errors(self):
        self.assertEqual(run(ROOT_PATH + r"\specs\dir.md", fs=FakeFS({ROOT_PATH + r"\specs\dir.md": DIR})).reason,
                         Reason.PATH_IS_DIRECTORY)
        self.assertEqual(run(ROOT_PATH + r"\specs\existing.md\x.md").reason, Reason.PATH_INVALID)
        self.assertEqual(run(ROOT_PATH + r"\specs\a.md", fs=FakeFS(error_on=ROOT_PATH + r"\specs")).reason,
                         Reason.PATH_FS_ERROR)
        missing_root = FakeFS()
        del missing_root.table[ROOT_PATH.lower()]
        self.assertEqual(run(ROOT_PATH + r"\specs\a.md", fs=missing_root).reason, Reason.PATH_FS_ERROR)

    def test_real_filesystem_reports_platform_errors(self):
        class NoAttrs:
            pass
        with mock.patch.object(h1.os, "lstat", return_value=NoAttrs()):
            with self.assertRaises(h1.FileSystemError):
                h1.RealFileSystem().lstat_attributes(r"C:\fictional")
        with mock.patch.object(h1.os, "lstat", side_effect=FileNotFoundError()):
            self.assertIsNone(h1.RealFileSystem().lstat_attributes(r"C:\fictional"))
        with mock.patch.object(h1.os, "lstat", side_effect=PermissionError()):
            with self.assertRaises(h1.FileSystemError):
                h1.RealFileSystem().lstat_attributes(r"C:\fictional")


class AuthorizationTests(unittest.TestCase):
    def test_missing_or_unreadable_authorization(self):
        for code in (Reason.AUTH_MISSING, Reason.AUTH_UNREADABLE, Reason.AUTH_MALFORMED):
            def loader(code=code):
                raise h1.AuthorizationError(code)
            with self.subTest(code=code):
                d = run(ROOT_PATH + r"\specs\a.md", loader=loader)
                self.assertEqual((d.verdict, d.reason), (DENY, code))
        d = run(ROOT_PATH + r"\specs\a.md", loader=lambda: {"not": "an authorization"})
        self.assertEqual(d.reason, Reason.AUTH_MALFORMED)

    def test_malformed_authorization_data(self):
        variants = [
            "not a dict",
            dict(auth_data(), extra=1),
            {k: v for k, v in auth_data().items() if k != "expires"},
            {k: v for k, v in auth_data().items() if k != "paths"},
            auth_data(schema_version="2"),
            auth_data(schema_version=1),
            auth_data(work_package="g0-06-02"),
            auth_data(work_package=""),
            auth_data(root="relative\\root"),
            auth_data(root=r"\\server\share\root"),
            auth_data(operations=[]),
            auth_data(operations=["Read"]),
            auth_data(operations="Write"),
            auth_data(paths=[]),
            auth_data(paths="specs/*.md"),
            auth_data(paths=["/specs/a.md"]),
            auth_data(paths=["../x.md"]),
            auth_data(paths=["specs/./a.md"]),
            auth_data(paths=["specs\\a.md"]),
            auth_data(paths=["C:/x.md"]),
            auth_data(paths=["**"]),
            auth_data(paths=["specs/**/a.md"]),
            auth_data(paths=["specs/a**"]),
            auth_data(paths=["specs/a?.md"]),
            auth_data(paths=["specs/[ab].md"]),
            auth_data(paths=["specs//a.md"]),
            auth_data(paths=["specs/con.md"]),
            auth_data(paths=[5]),
            auth_data(expires="2026-12-13T00:00:00"),
            auth_data(expires="tomorrow"),
            auth_data(expires=None),
            auth_data(not_before="2026-12-14T00:00:00+08:00"),
        ]
        for index, data in enumerate(variants):
            with self.subTest(index=index):
                with self.assertRaises(h1.AuthorizationError) as ctx:
                    h1.parse_authorization(data)
                self.assertEqual(ctx.exception.code, Reason.AUTH_MALFORMED)

    def test_parse_bytes(self):
        import json
        good = json.dumps(auth_data(), ensure_ascii=False).encode("utf-8")
        self.assertEqual(h1.parse_authorization_bytes(good).work_package, "AS-CLAUDE-G0-06-02")
        self.assertEqual(h1.parse_authorization_bytes(b"\xef\xbb\xbf" + good).work_package, "AS-CLAUDE-G0-06-02")
        for raw in (b"{bad", b"\xff\xfe", b'{"schema_version": "1", "schema_version": "1"}',
                    b" " * (h1.AUTH_MAX_BYTES + 1)):
            with self.subTest(raw=raw[:20]):
                with self.assertRaises(h1.AuthorizationError) as ctx:
                    h1.parse_authorization_bytes(raw)
                self.assertEqual(ctx.exception.code, Reason.AUTH_MALFORMED)

    def test_validity_window(self):
        path = ROOT_PATH + r"\specs\a.md"
        self.assertEqual(run(path, now=datetime(2026, 12, 13, 0, 0, tzinfo=timezone.utc)).reason, Reason.AUTH_EXPIRED)
        self.assertEqual(run(path, now=datetime(2026, 12, 11, 15, 59, tzinfo=timezone.utc)).reason,
                         Reason.AUTH_NOT_YET_VALID)
        no_start = {k: v for k, v in auth_data().items() if k != "not_before"}
        self.assertEqual(run(path, data=no_start).verdict, NEUTRAL)

    def test_root_and_operation_mismatch(self):
        path = ROOT_PATH + r"\specs\a.md"
        self.assertEqual(run(path, data=auth_data(root=ROOT_PATH + "2")).reason, Reason.AUTH_ROOT_MISMATCH)
        self.assertEqual(run(path, data=auth_data(root=r"C:\Other\Root")).reason, Reason.AUTH_ROOT_MISMATCH)
        self.assertEqual(run(path, data=auth_data(root=r"c:/fakehome/文件/工具/automation studio")).verdict, NEUTRAL)
        self.assertEqual(run(path, tool="Edit", data=auth_data(operations=["Write"])).reason,
                         Reason.AUTH_OPERATION_DENIED)

    def test_pattern_matching_rules(self):
        cases = [
            (("specs", "*.md"), ("specs", "a.md"), True),
            (("specs", "*.md"), ("specs", "sub", "a.md"), False),
            (("tests", "unit", "**"), ("tests", "unit"), False),
            (("tests", "unit", "**"), ("tests", "unit", "a", "b.py"), True),
            (("tests", "unit", "**"), ("tests", "unitx", "a.py"), False),
            (("readme.md",), ("readme.md",), True),
        ]
        for segments, rel, expected in cases:
            with self.subTest(segments=segments, rel=rel):
                self.assertEqual(h1.pattern_matches(segments, rel), expected)

    def test_default_loader_never_creates_and_checks_reparse(self):
        fs_missing_dir = FakeFS()
        del fs_missing_dir.table[(ROOT_PATH + r"\governance").lower()]
        with mock.patch("builtins.open") as opened:
            d = run(ROOT_PATH + r"\specs\a.md", fs=fs_missing_dir,
                    loader=h1.default_authorization_loader(ROOT, fs_missing_dir))
            opened.assert_not_called()
        self.assertEqual(d.reason, Reason.AUTH_MISSING)

        fs_no_file = FakeFS()
        with mock.patch("builtins.open") as opened:
            d = run(ROOT_PATH + r"\specs\a.md", fs=fs_no_file, loader=h1.default_authorization_loader(ROOT, fs_no_file))
            opened.assert_not_called()
        self.assertEqual(d.reason, Reason.AUTH_MISSING)

        fs_reparse = FakeFS({ROOT_PATH + r"\governance": DIR | REPARSE})
        d = run(ROOT_PATH + r"\specs\a.md", fs=fs_reparse, loader=h1.default_authorization_loader(ROOT, fs_reparse))
        self.assertEqual(d.reason, Reason.AUTH_UNREADABLE)

    def test_default_loader_reads_mocked_file(self):
        import json
        fs = FakeFS({ROOT_PATH + r"\governance\hook_authorization.json": FILE})
        content = json.dumps(auth_data(), ensure_ascii=False).encode("utf-8")
        with mock.patch("builtins.open", mock.mock_open(read_data=content)):
            d = run(ROOT_PATH + r"\specs\a.md", fs=fs, loader=h1.default_authorization_loader(ROOT, fs))
        self.assertEqual(d.verdict, NEUTRAL)
        with mock.patch("builtins.open", mock.mock_open(read_data=b"{broken")):
            d = run(ROOT_PATH + r"\specs\a.md", fs=fs, loader=h1.default_authorization_loader(ROOT, fs))
        self.assertEqual(d.reason, Reason.AUTH_MALFORMED)
        with mock.patch("builtins.open", side_effect=PermissionError()):
            d = run(ROOT_PATH + r"\specs\a.md", fs=fs, loader=h1.default_authorization_loader(ROOT, fs))
        self.assertEqual(d.reason, Reason.AUTH_UNREADABLE)


class WorkPackageIdTests(unittest.TestCase):
    """AS-G0-06-04B-05-02: one id rule for H1 and H5 (fullmatch; at most 64
    characters in total, the "AS-" prefix included)."""

    def test_existing_ids_remain_valid(self):
        for wp in ("AS-CLAUDE-G0-06-02", "AS-CLAUDE-G0-06-03", "AS-CLAUDE-G0-06-04A",
                   "AS-CLAUDE-G0-06-04B", "AS-1"):
            with self.subTest(wp=wp):
                self.assertTrue(h1.is_valid_work_package(wp))
                self.assertEqual(h1.parse_authorization(auth_data(work_package=wp)).work_package, wp)

    def test_length_limit_includes_prefix(self):
        self.assertEqual(h1.WORK_PACKAGE_MAX_CHARS, 64)
        longest = "AS-" + "A" * 61
        self.assertEqual(len(longest), 64)
        self.assertTrue(h1.is_valid_work_package(longest))
        self.assertFalse(h1.is_valid_work_package(longest + "A"))
        with self.assertRaises(h1.AuthorizationError):
            h1.parse_authorization(auth_data(work_package=longest + "A"))

    def test_rejects_newline_control_and_bad_format(self):
        bad = ["AS-X\n", "AS-X\r\n", "AS-X\r", "AS-\nX", "\nAS-X", "AS-X\x00", "AS-X\t", "AS-X\x7f",
               " AS-X", "AS-X ", "AS-", "AS--X", "as-x", "AS-x", "AS_X", "AS-X.Y", "AS-X/Y",
               "\uff21S-1", "AS-\uff11", "", None, 5, b"AS-X"]
        for wp in bad:
            with self.subTest(wp=repr(wp)):
                self.assertFalse(h1.is_valid_work_package(wp))
                with self.assertRaises(h1.AuthorizationError) as ctx:
                    h1.parse_authorization(auth_data(work_package=wp))
                self.assertEqual(ctx.exception.code, Reason.AUTH_MALFORMED)


class AncestorAndShortNameTests(unittest.TestCase):
    """G0-06-04A: reparse checks above the root; 8.3 short names denied."""

    def test_root_chain(self):
        self.assertEqual(h1.root_chain(ROOT), list(ANCESTORS) + [ROOT_PATH])

    def test_reparse_above_root(self):
        for ancestor in ANCESTORS:
            for suffix in (r"\specs\existing.md", r"\specs\not_yet.md", r"\tests\unit\新 資料夾\a b.py"):
                with self.subTest(ancestor=ancestor, suffix=suffix):
                    d = run(ROOT_PATH + suffix, fs=FakeFS({ancestor: DIR | REPARSE}))
                    self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_REPARSE))

    def test_unreliable_ancestors_fail_closed(self):
        for ancestor in ANCESTORS:
            missing = FakeFS()
            del missing.table[ancestor.lower()]
            with self.subTest(case="missing", ancestor=ancestor):
                self.assertEqual(run(ROOT_PATH + r"\specs\a.md", fs=missing).reason, Reason.PATH_FS_ERROR)
            with self.subTest(case="file", ancestor=ancestor):
                self.assertEqual(run(ROOT_PATH + r"\specs\a.md", fs=FakeFS({ancestor: FILE})).reason,
                                 Reason.PATH_FS_ERROR)
            with self.subTest(case="error", ancestor=ancestor):
                self.assertEqual(run(ROOT_PATH + r"\specs\a.md", fs=FakeFS(error_on=ancestor)).reason,
                                 Reason.PATH_FS_ERROR)

    def test_new_targets_under_chinese_and_space_dirs(self):
        fs = FakeFS()
        d = run(ROOT_PATH + r"\tests\unit\新 資料夾\深 層\測試 檔.py", fs=fs)
        self.assertEqual((d.verdict, d.reason), (NEUTRAL, Reason.H1_AUTHORIZED))
        checked = [p.lower() for p in fs.calls]
        for ancestor in ANCESTORS:
            self.assertIn(ancestor.lower(), checked)
        self.assertNotIn((ROOT_PATH + r"\tests\unit\新 資料夾").lower(), checked)
        d = run(ROOT_PATH + r"\docs\設計 文件\新 規格.md", fs=FakeFS({ROOT_PATH + r"\docs": DIR | REPARSE}))
        self.assertEqual(d.reason, Reason.PATH_REPARSE)

    def test_short_name_never_reaches_ask_or_authorization(self):
        def exploding_loader():
            raise AssertionError("authorization must not be consulted for short names")
        for rel in (r"specs\NEWFIL~1.MD", r"src\AS_HOO~1\run.py", r"GOVERN~1\hook_authorization.json",
                    r"EVIDEN~1\raw\hook_events.jsonl", r"tests\unit\DEEPDI~2\x.py"):
            with self.subTest(rel=rel):
                d = run(ROOT_PATH + "\\" + rel, loader=exploding_loader)
                self.assertEqual(d.verdict, DENY)
                self.assertIn(d.reason, (Reason.PATH_SHORTNAME_SUSPECT, Reason.PATH_PROTECTED))

    def test_evidence_log_protected_from_edit_write(self):
        broad = auth_data(paths=["evidence/**"])
        for rel in (r"evidence\raw\hook_events.jsonl", r"EVIDENCE\RAW\other.jsonl"):
            with self.subTest(rel=rel):
                self.assertEqual(run(ROOT_PATH + "\\" + rel, data=broad).reason, Reason.PATH_PROTECTED)
        self.assertEqual(run(ROOT_PATH + r"\evidence\reviewed.md", data=broad).verdict, NEUTRAL)


class NeverAllowTests(unittest.TestCase):
    def test_verdicts_are_never_allow(self):
        for path in (ROOT_PATH + r"\specs\a.md", ROOT_PATH + r"\CLAUDE.md", r"C:\x.md", "", ROOT_PATH + r"\specs\X~1.md"):
            with self.subTest(path=path):
                d = run(path)
                self.assertIn(d.verdict, VERDICTS)
                self.assertNotEqual(d.verdict, "allow")


if __name__ == "__main__":
    unittest.main()
