"""Developer self-tests for H4 (fictional root; in-memory file system and
reader; nothing is executed or written)."""

import ast
import builtins
import json
import os
import sys
import unittest
from unittest import mock

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import common  # noqa: E402
from as_hooks import h4_syntax_check as h4  # noqa: E402
from as_hooks import h1_path_guard as h1  # noqa: E402
from as_hooks.common import (  # noqa: E402
    DENY, NEUTRAL, HookInputError, Reason, RootInfo,
    FILE_ATTRIBUTE_DIRECTORY as DIR, FILE_ATTRIBUTE_REPARSE_POINT as REPARSE,
)

ROOT_PATH = r"C:\FakeHome\文件\工具\Automation Studio"
ROOT = RootInfo.from_path(ROOT_PATH)
FILE = 0x20
SECRET = "FICTIONAL_SECRET_VALUE_7c21"
ANCESTORS = ("C:\\", r"C:\FakeHome", r"C:\FakeHome\文件", r"C:\FakeHome\文件\工具")


class FakeFS:
    def __init__(self, entries=None, error_on=None):
        base = {a: DIR for a in ANCESTORS}
        base.update({ROOT_PATH: DIR, ROOT_PATH + r"\src": DIR, ROOT_PATH + r"\src\pkg": DIR,
                     ROOT_PATH + r"\src\pkg\mod.py": FILE})
        base.update(entries or {})
        self.table = {k.lower(): v for k, v in base.items()}
        self.error_on = (error_on or "").lower()

    def lstat_attributes(self, path):
        if self.error_on and path.lower() == self.error_on:
            raise h1.FileSystemError("simulated")
        return self.table.get(path.lower())


class FakeReader:
    def __init__(self, result):
        self.result = result
        self.calls = []

    def __call__(self, path, limit):
        self.calls.append((path, limit))
        if isinstance(self.result, BaseException):
            raise self.result
        return self.result


def post(path, tool="Write", cwd=ROOT_PATH):
    return {"hook_event_name": "PostToolUse", "tool_name": tool,
            "tool_input": {"file_path": path, "content": SECRET}, "cwd": cwd,
            "tool_response": {"success": True}}


def run(path, source=b"x = 1\n", fs=None, tool="Write", cwd=ROOT_PATH):
    reader = source if isinstance(source, FakeReader) else FakeReader(source)
    decision = h4.decide(post(path, tool, cwd), ROOT, fs=fs or FakeFS(), reader=reader)
    return decision, reader


MOD = ROOT_PATH + r"\src\pkg\mod.py"


class SourceCheckTests(unittest.TestCase):
    def test_valid_python(self):
        for source in (b"def f():\n    return 1\n", b"", b"# only a comment\n",
                       b"async def g():\n    await h()\n", "名稱 = '中文'\n".encode("utf-8")):
            with self.subTest(source=source[:30]):
                d = h4.check_source(source)
                self.assertEqual((d.verdict, d.reason, d.line), (NEUTRAL, Reason.PY_CHECK_OK, None))

    def test_syntax_errors_with_line(self):
        cases = [
            (b"def f(:\n    pass\n", 1),
            (b"x = 1\nif x\n    pass\n", 2),
            (b"def f():\n  a = 1\n    b = 2\n", 3),
            (b"x = (1,\n", 1),
        ]
        for source, line in cases:
            with self.subTest(source=source):
                d = h4.check_source(source)
                self.assertEqual((d.verdict, d.reason, d.line), (DENY, Reason.PY_SYNTAX_ERROR, line))

    def test_ast_ok_but_compile_rejects(self):
        cases = [(b"return 1\n", 1), (b"x = 1\n\nnonlocal y\n", 3), (b"y = 2\nawait z\n", 2)]
        for source, line in cases:
            with self.subTest(source=source):
                ast.parse(source.decode())  # proves the AST stage alone accepts it
                d = h4.check_source(source)
                self.assertEqual((d.verdict, d.reason, d.line), (DENY, Reason.PY_COMPILE_ERROR, line))

    def test_encodings(self):
        ok = [
            b"\xef\xbb\xbfx = '\xe4\xb8\xad\xe6\x96\x87'\n",
            "# -*- coding: big5 -*-\nx = '中文'\n".encode("big5"),
            "#!/usr/bin/env python\n# coding: latin-1\nx = 'caf\u00e9'\n".encode("latin-1"),
            "# vim: set fileencoding=cp950 :\nx = '測試'\n".encode("cp950"),
        ]
        for source in ok:
            with self.subTest(source=source[:30]):
                self.assertEqual(h4.check_source(source).reason, Reason.PY_CHECK_OK)
        bad = [
            b"x = '\xff\xfe'\n",
            b"# coding: no-such-codec-xyz\nx = 1\n",
            b"\xef\xbb\xbf# coding: latin-1\nx = 1\n",
            b"# coding: utf-8\nx = '\xc3\x28'\n",
            "# coding: ascii\nx = '中'\n".encode("utf-8"),
        ]
        for source in bad:
            with self.subTest(source=source[:30]):
                d = h4.check_source(source)
                self.assertEqual((d.verdict, d.reason), (DENY, Reason.PY_ENCODING_ERROR))

    def test_size_and_analysis_limits(self):
        self.assertEqual(h4.check_source(b"#" * (h4.MAX_SOURCE_BYTES + 1)).reason, Reason.PY_TOO_LARGE)
        self.assertEqual(h4.check_source(b"#" * h4.MAX_SOURCE_BYTES).reason, Reason.PY_CHECK_OK)
        with mock.patch.object(h4.ast, "parse", side_effect=RecursionError()):
            self.assertEqual(h4.check_source(b"x = 1\n").reason, Reason.PY_ANALYSIS_LIMIT)
        with mock.patch.object(h4.ast, "parse", side_effect=MemoryError()):
            self.assertEqual(h4.check_source(b"x = 1\n").reason, Reason.PY_ANALYSIS_LIMIT)
        d = h4.check_source(b"x = (" * 300 + b"1" + b")" * 300 + b"\n")
        self.assertEqual(d.verdict, DENY)
        self.assertIn(d.reason, (Reason.PY_SYNTAX_ERROR, Reason.PY_ANALYSIS_LIMIT))

    def test_null_bytes_and_non_bytes(self):
        d = h4.check_source(b"x = 1\x00\n")
        self.assertEqual(d.verdict, DENY)
        self.assertIn(d.reason, (Reason.PY_SYNTAX_ERROR, Reason.PY_COMPILE_ERROR))
        self.assertEqual(h4.check_source("x = 1").reason, Reason.PY_READ_ERROR)

    def test_code_is_never_executed(self):
        marker = "AS_H4_EXECUTION_MARKER"
        self.assertFalse(hasattr(builtins, marker))
        sources = [
            ("import builtins\nbuiltins.%s = True\n" % marker).encode(),
            b"raise SystemExit(7)\n",
            b"import os\nos._exit(3)\n",
            b"open('fictional_should_not_exist.txt', 'w').write('x')\n",
        ]
        with mock.patch("builtins.open") as opened:
            for source in sources:
                with self.subTest(source=source[:30]):
                    self.assertEqual(h4.check_source(source).reason, Reason.PY_CHECK_OK)
            opened.assert_not_called()
        self.assertFalse(hasattr(builtins, marker))

    def test_no_secret_in_output(self):
        sources = [
            ("API_KEY = '%s'\ndef broken(:\n" % SECRET).encode(),
            ("x = 1\nreturn '%s'\n" % SECRET).encode(),
            ("%s = = 1\n" % SECRET).encode(),
            ("nonlocal %s\n" % SECRET).encode(),
        ]
        for source in sources:
            with self.subTest(source=source[:20]):
                d = h4.check_source(source)
                self.assertEqual(d.verdict, DENY)
                rendered = common.render_post(d, "H4")[1]
                self.assertNotIn(SECRET, rendered)
                self.assertNotIn(SECRET, repr(d))
                self.assertNotIn("Traceback", rendered)


class PathAndReadTests(unittest.TestCase):
    def test_valid_file(self):
        d, reader = run(MOD)
        self.assertEqual((d.verdict, d.reason), (NEUTRAL, Reason.PY_CHECK_OK))
        self.assertEqual(reader.calls, [(r"C:\FakeHome\文件\工具\Automation Studio\src\pkg\mod.py", h4.MAX_SOURCE_BYTES)])

    def test_relative_case_and_edit(self):
        self.assertEqual(run(r"pkg\MOD.PY", cwd=ROOT_PATH + r"\src")[0].reason, Reason.PY_CHECK_OK)
        self.assertEqual(run(MOD, tool="Edit")[0].reason, Reason.PY_CHECK_OK)
        self.assertEqual(run(ROOT_PATH + r"\src\pkg\gui.pyw")[0].verdict, NEUTRAL)

    def test_non_python_and_unsupported_tool_skip(self):
        for path in (ROOT_PATH + r"\README.md", ROOT_PATH + r"\src\a.py.txt", ROOT_PATH + r"\src\a.pyc",
                     r"C:\Windows\notes.txt"):
            with self.subTest(path=path):
                d, reader = run(path)
                self.assertEqual((d.verdict, d.reason), (NEUTRAL, Reason.PY_NOT_PYTHON))
                self.assertEqual(reader.calls, [])
        d, reader = run(MOD, tool="Bash")
        self.assertEqual((d.verdict, d.reason), (NEUTRAL, Reason.UNSUPPORTED_TOOL))
        self.assertEqual(reader.calls, [])

    def test_missing_file_path_field(self):
        event = post(MOD)
        event["tool_input"] = {}
        with self.assertRaises(HookInputError):
            h4.decide(event, ROOT, fs=FakeFS(), reader=FakeReader(b""))

    def test_unsafe_paths_are_not_read(self):
        cases = [
            (r"C:\Windows\x.py", Reason.PATH_OUTSIDE_ROOT),
            (ROOT_PATH + r"2\x.py", Reason.PATH_OUTSIDE_ROOT),
            (r"\\server\share\x.py", Reason.PATH_UNC),
            ("\\\\?\\" + ROOT_PATH + r"\x.py", Reason.PATH_DEVICE),
            (ROOT_PATH + r"\src\a:b.py", Reason.PATH_ADS),
            (ROOT_PATH + r"\src\..\..\x.py", Reason.PATH_TRAVERSAL),
            (ROOT_PATH + r"\src\nul.py", Reason.PATH_RESERVED_NAME),
        ]
        for path, code in cases:
            with self.subTest(path=path):
                d, reader = run(path)
                self.assertEqual((d.verdict, d.reason), (DENY, code))
                self.assertEqual(reader.calls, [])

    def test_reparse_simulation(self):
        for entries in ({ROOT_PATH: DIR | REPARSE}, {ROOT_PATH + r"\src": DIR | REPARSE},
                        {ROOT_PATH + r"\src\pkg\mod.py": FILE | REPARSE}):
            with self.subTest(entries=list(entries)):
                d, reader = run(MOD, fs=FakeFS(entries))
                self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_REPARSE))
                self.assertEqual(reader.calls, [])
        d, _ = run(MOD, fs=FakeFS(error_on=ROOT_PATH + r"\src"))
        self.assertEqual(d.reason, Reason.PATH_FS_ERROR)
        d, _ = run(MOD, fs=FakeFS({MOD: DIR}))
        self.assertEqual(d.reason, Reason.PATH_IS_DIRECTORY)

    def test_read_errors(self):
        cases = [(FileNotFoundError(), Reason.PY_FILE_MISSING), (PermissionError(), Reason.PY_READ_ERROR),
                 (IsADirectoryError(), Reason.PY_READ_ERROR), (OSError(), Reason.PY_READ_ERROR)]
        for exc, code in cases:
            with self.subTest(exc=type(exc).__name__):
                d, _ = run(ROOT_PATH + r"\src\pkg\new.py", source=FakeReader(exc))
                self.assertEqual((d.verdict, d.reason), (DENY, code))

    def test_protected_files_are_still_checked_read_only(self):
        fs = FakeFS({ROOT_PATH + r"\src\as_hooks": DIR, ROOT_PATH + r"\src\as_hooks\run.py": FILE})
        d, reader = run(ROOT_PATH + r"\src\as_hooks\run.py", source=b"def (:\n", fs=fs)
        self.assertEqual((d.reason, d.line), (Reason.PY_SYNTAX_ERROR, 1))
        self.assertEqual(len(reader.calls), 1)

    def test_no_authorization_needed_after_write(self):
        with mock.patch.object(h1, "check_authorization", side_effect=AssertionError("must not be called")), \
                mock.patch.object(h1, "default_authorization_loader", side_effect=AssertionError("must not be called")):
            self.assertEqual(run(MOD)[0].reason, Reason.PY_CHECK_OK)

    def test_default_reader_binary_with_limit(self):
        handle = mock.mock_open(read_data=b"x = 1\n")
        with mock.patch("builtins.open", handle):
            self.assertEqual(h4.default_reader(r"C:\fictional\a.py", 10), b"x = 1\n")
        handle.assert_called_once_with(r"C:\fictional\a.py", "rb")
        handle().read.assert_called_once_with(11)

    def test_reparse_above_root_is_not_read(self):
        for ancestor in ANCESTORS:
            with self.subTest(ancestor=ancestor):
                d, reader = run(MOD, fs=FakeFS({ancestor: DIR | REPARSE}))
                self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_REPARSE))
                self.assertEqual(reader.calls, [])
        missing = FakeFS()
        del missing.table[ANCESTORS[1].lower()]
        d, reader = run(MOD, fs=missing)
        self.assertEqual(d.reason, Reason.PATH_FS_ERROR)
        self.assertEqual(reader.calls, [])

    def test_short_name_is_not_read(self):
        d, reader = run(ROOT_PATH + r"\src\AS_HOO~1\run.py")
        self.assertEqual((d.verdict, d.reason), (DENY, Reason.PATH_SHORTNAME_SUSPECT))
        self.assertEqual(reader.calls, [])

    def test_missing_target_under_chinese_space_dir(self):
        d, _ = run(ROOT_PATH + r"\src\新 模組\不存在.py", source=FakeReader(FileNotFoundError()))
        self.assertEqual(d.reason, Reason.PY_FILE_MISSING)

    def test_post_feedback_format(self):
        d, _ = run(MOD, source=("TOKEN = '%s'\nif True\n" % SECRET).encode())
        code, out, err = common.render_post(d, "H4")
        self.assertEqual((code, err), (0, ""))
        payload = json.loads(out)
        self.assertEqual(payload["decision"], "block")
        self.assertIn("PY_SYNTAX_ERROR", payload["reason"])
        self.assertIn("(line 2)", payload["reason"])
        self.assertNotIn(SECRET, out)


if __name__ == "__main__":
    unittest.main()
