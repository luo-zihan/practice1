"""Developer self-tests for the hook entry point.

In-process tests inject streams, environment, a fictional root and, unless
a test passes sink=None on purpose (with mocked sink classes),
NullEvidenceSink. Subprocess tests run the current interpreter in isolated
mode (-I -B) against the real workspace root:
  * fail-closed tests (invalid input, unsupported event, unknown selector)
    run the real run.py; those paths return before any evidence record;
  * decision tests run a separate test entry (_TEST_ENTRY, passed as a
    subprocess argument list with -c, no shell involved, never referenced by
    .claude/settings.json) that calls run.main() with NullEvidenceSink and,
    for H1, an injected or real-but-redirected authorization loader.
No test reads the real authorization file or writes evidence/raw.
"""

import io
import json
import os
import subprocess
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import common, h1_path_guard, h5_evidence, run  # noqa: E402
from as_hooks.common import DENY, NEUTRAL, Decision, Reason, RootError, RootInfo  # noqa: E402

FAKE_ROOT = r"C:\FakeHome\文件\工具\Automation Studio"
RUN_PY = os.path.join(_SRC, "as_hooks", "run.py")
SECRET = "FICTIONAL_SECRET_TOKEN_9f3a"

# Test-only entry point (subprocess argument list, -c); .claude/settings.json
# never references it. It runs the real run.main() (real stdin, real trusted
# root, real context checks) with NullEvidenceSink. Modes:
#   plain                 unchanged hooks
#   auth-missing          H1 gets a loader that raises AUTH_MISSING (error propagation)
#   real-loader-missing   H1 uses the real default_authorization_loader, with the
#                         governance directory reported missing (the real file is never read)
_TEST_ENTRY = "\n".join([
    "import ntpath",
    "import sys",
    "sys.path.insert(0, sys.argv[1])",
    "from as_hooks import h1_path_guard, h5_evidence, run",
    "from as_hooks.common import Reason",
    "hooks = dict(run.HOOKS)",
    "mode = sys.argv[3]",
    "if mode == 'auth-missing':",
    "    def _missing():",
    "        raise h1_path_guard.AuthorizationError(Reason.AUTH_MISSING)",
    "    hooks['h1'] = ('H1', lambda ev, root: h1_path_guard.decide(ev, root, load_authorization=_missing), run.PRE)",
    "elif mode == 'real-loader-missing':",
    "    class _NoGovernanceFS(h1_path_guard.RealFileSystem):",
    "        def lstat_attributes(self, path):",
    "            if ntpath.basename(path).lower() == 'governance':",
    "                return None",
    "            return super().lstat_attributes(path)",
    "    def _real_loader(ev, root):",
    "        fs = _NoGovernanceFS()",
    "        return h1_path_guard.decide(ev, root, fs=fs, load_authorization=h1_path_guard.default_authorization_loader(root, fs))",
    "    hooks['h1'] = ('H1', _real_loader, run.PRE)",
    "elif mode != 'plain':",
    "    sys.exit(3)",
    "sys.exit(run.main(argv=[sys.argv[2]], sink=h5_evidence.NullEvidenceSink(), hooks=hooks))",
    "",
])


def event(tool="Bash", tool_input=None, cwd=FAKE_ROOT, name="PreToolUse"):
    return {"hook_event_name": name, "tool_name": tool,
            "tool_input": tool_input if tool_input is not None else {"command": "git status"},
            "cwd": cwd, "session_id": "fictional"}


def call(argv, payload, env=None, **kw):
    raw = payload if isinstance(payload, bytes) else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    out, err = io.StringIO(), io.StringIO()
    kw.setdefault("sink", h5_evidence.NullEvidenceSink())  # never the production sink by default
    code = run.main(argv=argv, stdin=io.BytesIO(raw), stdout=out, stderr=err,
                    env={"CLAUDE_PROJECT_DIR": FAKE_ROOT} if env is None else env,
                    root_provider=kw.pop("root_provider", lambda: RootInfo.from_path(FAKE_ROOT)), **kw)
    return code, out.getvalue(), err.getvalue()


class InProcessRunnerTests(unittest.TestCase):
    def test_neutral_deny_ask(self):
        self.assertEqual(call(["h2"], event()), (0, "", ""))
        code, out, err = call(["h2"], event(tool_input={"command": "git push " + SECRET}))
        self.assertEqual((code, err), (0, ""))
        spec = json.loads(out)["hookSpecificOutput"]
        self.assertEqual(spec["permissionDecision"], "deny")
        self.assertIn(Reason.SHELL_GIT_DANGEROUS, spec["permissionDecisionReason"])
        self.assertNotIn(SECRET, out)
        code, out, _ = call(["h2"], event(tool="PowerShell", tool_input={"command": "iex $x"}))
        self.assertEqual(json.loads(out)["hookSpecificOutput"]["permissionDecision"], "ask")

    def test_selector_errors(self):
        # G0-06-03: h4 is implemented; H5 is an evidence sink, not a selector.
        for argv, code in (([], Reason.UNKNOWN_HOOK), (["h1", "h2"], Reason.UNKNOWN_HOOK),
                           (["h9"], Reason.UNKNOWN_HOOK), (["h3"], Reason.UNKNOWN_HOOK),
                           (["h5"], Reason.UNKNOWN_HOOK), (["h6"], Reason.UNKNOWN_HOOK)):
            with self.subTest(argv=argv):
                exit_code, out, err = call(argv, event())
                self.assertEqual((exit_code, out), (2, ""))
                self.assertIn(code, err)

    def test_invalid_input_fails_closed(self):
        missing = event()
        del missing["tool_input"]
        cases = [
            (b"{not json", Reason.INPUT_MALFORMED_JSON),
            (b"\xff\xfe", Reason.INPUT_NOT_UTF8),
            (missing, Reason.INPUT_MISSING_FIELD),
            (event(name="PostToolUse"), Reason.UNSUPPORTED_EVENT),
            (event(tool_input={"command": ["git", "push"]}), Reason.INPUT_INVALID_FIELD),
            (event(tool="Write", tool_input={"content": "x"}), Reason.INPUT_MISSING_FIELD),
        ]
        for payload, code in cases:
            hook = "h1" if isinstance(payload, dict) and payload.get("tool_name") == "Write" else "h2"
            with self.subTest(code=code):
                exit_code, out, err = call([hook], payload)
                self.assertEqual((exit_code, out), (2, ""))
                self.assertIn(code, err)

    def test_unsupported_tool_denies(self):
        code, out, _ = call(["h2"], event(tool="Write", tool_input={"command": "x"}))
        self.assertEqual(code, 0)
        self.assertIn(Reason.UNSUPPORTED_TOOL, out)

    def test_context_mismatch_denies(self):
        for env, cwd, reason in (({}, FAKE_ROOT, Reason.CONTEXT_PROJECT_DIR_MISSING),
                                 ({"CLAUDE_PROJECT_DIR": FAKE_ROOT + "2"}, FAKE_ROOT, Reason.CONTEXT_PROJECT_DIR_MISMATCH),
                                 (None, r"C:\Windows", Reason.CONTEXT_CWD_OUTSIDE)):
            with self.subTest(reason=reason):
                code, out, _ = call(["h2"], event(cwd=cwd), env=env)
                self.assertEqual(code, 0)
                spec = json.loads(out)["hookSpecificOutput"]
                self.assertEqual((spec["permissionDecision"], reason in spec["permissionDecisionReason"]), ("deny", True))

    def test_internal_errors_fail_closed(self):
        def boom(_event, _root):
            raise RuntimeError(SECRET)

        def not_a_decision(_event, _root):
            return "allow"

        def root_fails():
            raise RootError("x")

        for kw, code in (({"hooks": {"h2": ("H2", boom)}}, Reason.INTERNAL_ERROR),
                         ({"hooks": {"h2": ("H2", not_a_decision)}}, Reason.INTERNAL_ERROR),
                         ({"root_provider": root_fails}, Reason.ROOT_UNTRUSTED)):
            with self.subTest(code=code):
                exit_code, out, err = call(["h2"], event(), **kw)
                self.assertEqual((exit_code, out), (2, ""))
                self.assertIn(code, err)
                self.assertNotIn(SECRET, err)
                self.assertNotIn("allow", out)

    def test_evidence_sink_interface(self):
        records = []

        class Recorder:
            def record(self, record):
                records.append(record)

        class Broken:
            def record(self, record):
                raise OSError("disk full")

        call(["h2"], event(tool_input={"command": "git push " + SECRET}), sink=Recorder())
        self.assertEqual(records, [{"hook": "H2", "event": "PreToolUse", "tool": "Bash",
                                    "decision": DENY, "reason": Reason.SHELL_GIT_DANGEROUS}])
        self.assertNotIn(SECRET, json.dumps(records))
        code, out, _ = call(["h2"], event(tool_input={"command": "git push"}), sink=Broken())
        self.assertEqual(code, 0)
        self.assertIn('"deny"', out)

    def test_h5_stream_sink_integration(self):
        from datetime import datetime, timezone
        from as_hooks import h5_evidence

        stream = io.StringIO()
        sink = h5_evidence.StreamEvidenceSink(stream, work_package="AS-CLAUDE-G0-06-03",
                                              clock=lambda: datetime(2026, 12, 12, 4, 0, tzinfo=timezone.utc))
        call(["h2"], event(tool_input={"command": "git push " + SECRET}), sink=sink)
        call(["h2"], event(tool_input={"command": "git status"}), sink=sink)
        lines = stream.getvalue().splitlines()
        self.assertEqual(len(lines), 2)
        first = json.loads(lines[0])
        self.assertEqual(first, {"ts": "2026-12-12T04:00:00.000000Z", "wp": "AS-CLAUDE-G0-06-03",
                                 "event": "PreToolUse", "hook": "H2", "tool": "Bash",
                                 "decision": "deny", "reason": Reason.SHELL_GIT_DANGEROUS})
        self.assertEqual(json.loads(lines[1])["decision"], "neutral")
        self.assertNotIn(SECRET, stream.getvalue())

    def test_h5_failure_never_relaxes_decisions(self):
        from as_hooks import h5_evidence

        class FailingStream:
            def write(self, _text):
                raise OSError("simulated disk failure")

        sink = h5_evidence.StreamEvidenceSink(FailingStream())
        for argv, payload, expected in (
                (["h2"], event(tool_input={"command": "git push"}), "deny"),
                (["h2"], event(tool="PowerShell", tool_input={"command": "iex $x"}), "ask")):
            with self.subTest(expected=expected):
                code, out, err = call(argv, payload, sink=sink)
                self.assertEqual(code, 0)
                self.assertEqual(json.loads(out)["hookSpecificOutput"]["permissionDecision"], expected)
                self.assertEqual(err, common.evidence_failure_notice())
        # G0-06-04A: neutral stays neutral (exit 0, no stdout); only a fixed notice is added.
        self.assertEqual(call(["h2"], event(), sink=sink), (0, "", common.evidence_failure_notice()))

    def test_evidence_failure_notice_is_fixed_and_safe(self):
        class Leaky:
            def record(self, record):
                raise RuntimeError(SECRET)

        for argv, payload in ((["h2"], event(tool_input={"command": "git push " + SECRET})),
                              (["h2"], event(tool_input={"command": "git status"}))):
            with self.subTest(payload=payload["tool_input"]["command"][:10]):
                base_code, base_out, base_err = call(argv, payload)
                code, out, err = call(argv, payload, sink=Leaky())
                self.assertEqual((code, out), (base_code, base_out))
                self.assertEqual(err, base_err + common.evidence_failure_notice())
                self.assertNotIn(SECRET, err)
                self.assertIn(Reason.EVIDENCE_WRITE_FAILED, err)

    def test_h1_h2_outputs_unchanged_by_sinks(self):
        from as_hooks import h5_evidence
        payloads = [(["h2"], event(tool_input={"command": c})) for c in ("git push", "iex $x", "git status")]
        for argv, payload in payloads:
            with self.subTest(command=payload["tool_input"]["command"]):
                plain = call(argv, payload)
                null = call(argv, payload, sink=h5_evidence.NullEvidenceSink())
                stream = call(argv, payload, sink=h5_evidence.StreamEvidenceSink(io.StringIO()))
                self.assertEqual(plain, null)
                self.assertEqual(plain, stream)

    def test_h4_in_process_post_output(self):
        from as_hooks import h4_syntax_check
        from as_hooks.common import FILE_ATTRIBUTE_DIRECTORY

        dirs = {p.lower() for p in ("C:\\", r"C:\FakeHome", r"C:\FakeHome\文件", r"C:\FakeHome\文件\工具",
                                     FAKE_ROOT, FAKE_ROOT + r"\src")}

        class FS:
            def lstat_attributes(self, path):
                return FILE_ATTRIBUTE_DIRECTORY if path.lower() in dirs else None

        sources = {"bad": b"API_KEY = '" + SECRET.encode() + b"'\ndef broken(:\n", "good": b"x = 1\n"}

        def make_hook(name):
            def decide(ev, root):
                return h4_syntax_check.decide(ev, root, fs=FS(), reader=lambda p, n: sources[name])
            return {"h4": ("H4", decide, "PostToolUse")}

        post = event(tool="Write", tool_input={"file_path": FAKE_ROOT + r"\src\m.py"}, name="PostToolUse")
        code, out, err = call(["h4"], post, hooks=make_hook("bad"))
        self.assertEqual((code, err), (0, ""))
        payload = json.loads(out)
        self.assertEqual(payload, {"decision": "block",
                                   "reason": "AS-H4 PY_SYNTAX_ERROR: python syntax error; the write already happened (line 2)"})
        self.assertNotIn(SECRET, out)
        self.assertEqual(call(["h4"], post, hooks=make_hook("good")), (0, "", ""))
        code, out, err = call(["h4"], post, hooks={"h4": ("H4", lambda e, r: 1 / 0, "PostToolUse")})
        self.assertEqual((code, out), (1, ""))
        self.assertIn(Reason.INTERNAL_ERROR, err)
        code, out, err = call(["h4"], post, hooks={"h4": ("H4", lambda e, r: Decision("ask", Reason.PY_CHECK_OK), "PostToolUse")})
        self.assertEqual((code, out), (1, ""))
        self.assertIn(Reason.INTERNAL_ERROR, err)


IN_WINDOW = datetime(2026, 12, 12, 6, 0, tzinfo=timezone.utc)


def fake_authorization(**over):
    data = {"schema_version": "1", "work_package": "AS-CLAUDE-G0-06-04B", "root": FAKE_ROOT,
            "operations": ["Edit", "Write"], "paths": ["specs/*.py"],
            "not_before": "2026-12-12T00:00:00+08:00", "expires": "2026-12-13T00:00:00+08:00"}
    data.update(over)
    return h1_path_guard.parse_authorization(data)


def raising_loader(code):
    def load():
        raise h1_path_guard.AuthorizationError(code)
    return load


class EvidenceWiringTests(unittest.TestCase):
    """AS-G0-06-04B-05-02: sink wiring for stage 1 and the simulated stage 2.
    Mocks only; the real authorization file and evidence/raw are never touched."""

    def capture_class(self, fail=False):
        built = []

        class FakeFileSink:
            def __init__(self, root, work_package=None, enabled=False):
                built.append({"root": root, "wp": work_package, "enabled": enabled, "records": []})

            def record(self, record):
                if fail:
                    raise h5_evidence.EvidenceError("evidence lock timed out")
                built[-1]["records"].append(record)

        return FakeFileSink, built

    def lazy(self, fake_class, loader):
        return lambda root_provider: run._LazyFileSink(root_provider, load_authorization=loader,
                                                       file_sink_class=fake_class, clock=lambda: IN_WINDOW)

    def test_evidence_work_package_rules(self):
        root = RootInfo.from_path(FAKE_ROOT)
        valid = fake_authorization()

        def boom():
            raise RuntimeError(SECRET)

        bad_id = h1_path_guard.Authorization("AS-X\n", root, frozenset({"Write"}), (("x",),), None,
                                             datetime(2026, 12, 13, tzinfo=timezone.utc))
        cases = [
            ("valid", lambda: valid, IN_WINDOW, "AS-CLAUDE-G0-06-04B"),
            ("missing", raising_loader(Reason.AUTH_MISSING), IN_WINDOW, h5_evidence.UNASSIGNED),
            ("unreadable", raising_loader(Reason.AUTH_UNREADABLE), IN_WINDOW, h5_evidence.UNASSIGNED),
            ("malformed", raising_loader(Reason.AUTH_MALFORMED), IN_WINDOW, h5_evidence.UNASSIGNED),
            ("not_yet_valid", lambda: valid, datetime(2026, 12, 11, 15, 0, tzinfo=timezone.utc), h5_evidence.UNASSIGNED),
            ("expired", lambda: valid, datetime(2026, 12, 12, 16, 0, tzinfo=timezone.utc), h5_evidence.UNASSIGNED),
            ("root_mismatch", lambda: fake_authorization(root=FAKE_ROOT + "2"), IN_WINDOW, h5_evidence.UNASSIGNED),
            ("not_an_authorization", lambda: {"work_package": "AS-X"}, IN_WINDOW, h5_evidence.UNASSIGNED),
            ("loader_error", boom, IN_WINDOW, h5_evidence.UNASSIGNED),
            ("invalid_id", lambda: bad_id, IN_WINDOW, h5_evidence.UNASSIGNED),
        ]
        for name, loader, now, expected in cases:
            with self.subTest(case=name):
                self.assertEqual(run._evidence_work_package(root, loader, now), expected)

    def test_default_sink_follows_stage_switch(self):
        def provider():
            return RootInfo.from_path(FAKE_ROOT)
        with mock.patch.object(h5_evidence, "FILE_OUTPUT_ENABLED", False):
            self.assertIsInstance(run._default_sink(provider), h5_evidence.NullEvidenceSink)
        with mock.patch.object(h5_evidence, "FILE_OUTPUT_ENABLED", True):
            self.assertIsInstance(run._default_sink(provider), run._LazyFileSink)
        self.assertIs(run._LazyFileSink(provider)._file_sink_class, h5_evidence.FileEvidenceSink)

    def test_stage1_main_records_nothing(self):
        payload = event(tool_input={"command": "git push " + SECRET})
        with mock.patch.object(h5_evidence, "FILE_OUTPUT_ENABLED", False):
            with mock.patch.object(h5_evidence, "FileEvidenceSink") as file_sink:
                result = call(["h2"], payload, sink=None)
        file_sink.assert_not_called()
        self.assertEqual(result, call(["h2"], payload))

    def test_main_without_sink_uses_production_path(self):
        payload = event(tool_input={"command": "git push " + SECRET})
        for loader, expected_wp in ((fake_authorization, "AS-CLAUDE-G0-06-04B"),
                                    (raising_loader(Reason.AUTH_EXPIRED), h5_evidence.UNASSIGNED)):
            with self.subTest(wp=expected_wp):
                fake_class, built = self.capture_class()
                with mock.patch.object(run, "_default_sink", self.lazy(fake_class, loader)):
                    result = call(["h2"], payload, sink=None)
                self.assertEqual(result, call(["h2"], payload))
                self.assertEqual(len(built), 1)
                self.assertEqual((built[0]["wp"], built[0]["enabled"]), (expected_wp, True))
                self.assertTrue(built[0]["root"].same_as(RootInfo.from_path(FAKE_ROOT)))
                self.assertEqual(built[0]["records"], [{"hook": "H2", "event": "PreToolUse", "tool": "Bash",
                                                        "decision": DENY, "reason": Reason.SHELL_GIT_DANGEROUS}])
                self.assertNotIn(SECRET, json.dumps(built[0]["records"]))

    def test_fail_closed_paths_never_offer_records(self):
        fake_class, built = self.capture_class()
        missing = event()
        del missing["tool_input"]
        cases = ((["h2"], b"{bad"), (["h2"], missing), (["h5"], event()),
                 (["h1"], event(name="PostToolUse")), (["h4"], event()))
        with mock.patch.object(run, "_default_sink", self.lazy(fake_class, fake_authorization)):
            for argv, payload in cases:
                with self.subTest(argv=argv):
                    code, out, _ = call(argv, payload, sink=None)
                    self.assertIn(code, (1, 2))
                    self.assertEqual(out, "")
        self.assertEqual(built, [])

    def test_file_sink_failure_keeps_every_decision(self):
        fake_class, _ = self.capture_class(fail=True)
        hooks = {
            "h1": ("H1", lambda e, r: Decision(DENY, Reason.AUTH_PATH_NOT_ALLOWED)),
            "h2": run.HOOKS["h2"],
            "h4": ("H4", lambda e, r: Decision(DENY, Reason.PY_SYNTAX_ERROR, 1), "PostToolUse"),
        }
        cases = [
            (["h1"], event(tool="Write", tool_input={"file_path": FAKE_ROOT + r"\x.md"})),
            (["h2"], event(tool_input={"command": "git push"})),
            (["h2"], event(tool="PowerShell", tool_input={"command": "iex $x"})),
            (["h2"], event()),
            (["h4"], event(tool="Edit", tool_input={"file_path": FAKE_ROOT + r"\x.py"}, name="PostToolUse")),
        ]
        with mock.patch.object(run, "_default_sink", self.lazy(fake_class, fake_authorization)):
            for index, (argv, payload) in enumerate(cases):
                with self.subTest(case=index):
                    base_code, base_out, base_err = call(argv, payload, hooks=hooks)
                    code, out, err = call(argv, payload, hooks=hooks, sink=None)
                    self.assertEqual((code, out), (base_code, base_out))
                    self.assertEqual(err, base_err + common.evidence_failure_notice())


class SubprocessRunnerTests(unittest.TestCase):
    """Current interpreter with -I -B, real stdin bytes, real trusted root.
    invoke(): real run.py, fail-closed paths only. invoke_entry(): _TEST_ENTRY."""

    def _spawn(self, args, payload, env_override=None):
        raw = payload if isinstance(payload, bytes) else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        env = dict(os.environ)
        env["CLAUDE_PROJECT_DIR"] = _ROOT
        if env_override:
            env.update(env_override)
        proc = subprocess.run(args, input=raw, capture_output=True, timeout=60, env=env, cwd=_ROOT)
        return proc.returncode, proc.stdout.decode("utf-8"), proc.stderr.decode("utf-8")

    def invoke(self, hook, payload, env_override=None):
        """Real run.py: fail-closed paths only (they return before any evidence record)."""
        return self._spawn([sys.executable, "-I", "-B", RUN_PY, hook], payload, env_override)

    def invoke_entry(self, hook, payload, mode="plain", env_override=None):
        """Test entry (_TEST_ENTRY): real run.main() with NullEvidenceSink."""
        return self._spawn([sys.executable, "-I", "-B", "-c", _TEST_ENTRY, _SRC, hook, mode], payload, env_override)

    def real_event(self, tool, tool_input):
        return {"hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": tool_input,
                "cwd": _ROOT, "session_id": "fictional"}

    def decision(self, out):
        return json.loads(out)["hookSpecificOutput"]

    def test_h2_deny_ask_neutral(self):
        code, out, err = self.invoke_entry("h2", self.real_event("PowerShell", {"command": "git push origin " + SECRET}))
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(self.decision(out)["permissionDecision"], "deny")
        self.assertNotIn(SECRET, out)
        code, out, _ = self.invoke_entry("h2", self.real_event("PowerShell", {"command": "Invoke-Expression $x"}))
        self.assertEqual(self.decision(out)["permissionDecision"], "ask")
        self.assertEqual(self.invoke_entry("h2", self.real_event("Bash", {"command": "git status"})), (0, "", ""))

    def test_h1_real_root_without_authorization_file(self):
        """AUTH_MISSING propagation via an injected loader: independent of the real authorization file."""
        cases = [
            (os.path.join(_ROOT, "specs", "新 規格.md"), Reason.AUTH_MISSING),
            (os.path.join(_ROOT, "CLAUDE.md"), Reason.PATH_PROTECTED),
            (os.path.join(_ROOT, "src", "as_hooks", "run.py"), Reason.PATH_PROTECTED),
            (_ROOT + "2\\x.md", Reason.PATH_OUTSIDE_ROOT),
            (r"\\server\share\x.md", Reason.PATH_UNC),
        ]
        for path, reason in cases:
            with self.subTest(reason=reason):
                code, out, err = self.invoke_entry("h1", self.real_event("Write", {"file_path": path, "content": SECRET}),
                                                   mode="auth-missing")
                self.assertEqual((code, err), (0, ""))
                spec = self.decision(out)
                self.assertEqual(spec["permissionDecision"], "deny")
                self.assertIn(reason, spec["permissionDecisionReason"])
                self.assertNotIn(SECRET, out)
                self.assertNotIn("allow", out)

    def test_h1_real_loader_reports_missing_independently(self):
        """Real default_authorization_loader with the governance directory
        reported missing: AUTH_MISSING without opening the real file."""
        path = os.path.join(_ROOT, "specs", "probe.md")
        code, out, err = self.invoke_entry("h1", self.real_event("Write", {"file_path": path, "content": SECRET}),
                                           mode="real-loader-missing")
        self.assertEqual((code, err), (0, ""))
        spec = self.decision(out)
        self.assertEqual(spec["permissionDecision"], "deny")
        self.assertIn(Reason.AUTH_MISSING, spec["permissionDecisionReason"])
        self.assertNotIn(SECRET, out)

    def test_invalid_stdin_exit_2(self):
        missing = self.real_event("Bash", {"command": "x"})
        del missing["cwd"]
        for hook, raw, reason in (("h2", b"{oops", Reason.INPUT_MALFORMED_JSON),
                                  ("h2", b"\xff\xfe\xfd", Reason.INPUT_NOT_UTF8),
                                  ("h2", json.dumps(missing).encode(), Reason.INPUT_MISSING_FIELD),
                                  ("h1", json.dumps(dict(missing, cwd=_ROOT, hook_event_name="Stop")).encode(),
                                   Reason.UNSUPPORTED_EVENT),
                                  ("h5", b"{}", Reason.UNKNOWN_HOOK)):
            with self.subTest(reason=reason):
                code, out, err = self.invoke(hook, raw)
                self.assertEqual((code, out), (2, ""))
                self.assertIn(reason, err)
                self.assertNotIn("Traceback", err)

    def test_h4_post_tool_use(self):
        post = dict(self.real_event("Write", {"file_path": os.path.join(_SRC, "as_hooks", "common.py"),
                                              "content": SECRET}), hook_event_name="PostToolUse",
                    tool_response={"success": True})
        self.assertEqual(self.invoke_entry("h4", post), (0, "", ""))
        cases = [
            (os.path.join(_ROOT, "specs", "不存在 檔案.py"), Reason.PY_FILE_MISSING),
            (_ROOT + "2\\x.py", Reason.PATH_OUTSIDE_ROOT),
        ]
        for path, reason in cases:
            with self.subTest(reason=reason):
                event = dict(post, tool_input={"file_path": path, "content": SECRET})
                code, out, err = self.invoke_entry("h4", event)
                self.assertEqual((code, err), (0, ""))
                payload = json.loads(out)
                self.assertEqual(payload["decision"], "block")
                self.assertIn(reason, payload["reason"])
                self.assertNotIn(SECRET, out)
                self.assertNotIn("allow", out)
        skip = dict(post, tool_input={"file_path": os.path.join(_ROOT, "README.md")})
        self.assertEqual(self.invoke_entry("h4", skip), (0, "", ""))

    def test_h4_errors_are_non_blocking(self):
        pre_event = self.real_event("Write", {"file_path": os.path.join(_ROOT, "x.py")})
        for raw, reason in ((b"{oops", Reason.INPUT_MALFORMED_JSON),
                            (json.dumps(pre_event).encode(), Reason.UNSUPPORTED_EVENT)):
            with self.subTest(reason=reason):
                code, out, err = self.invoke("h4", raw)
                self.assertEqual((code, out), (1, ""))
                self.assertIn(reason, err)
                self.assertNotIn("Traceback", err)
        post_to_h1 = dict(pre_event, hook_event_name="PostToolUse")
        code, out, err = self.invoke("h1", json.dumps(post_to_h1).encode())
        self.assertEqual((code, out), (2, ""))
        self.assertIn(Reason.UNSUPPORTED_EVENT, err)

    def test_project_dir_mismatch_denies(self):
        code, out, _ = self.invoke_entry("h2", self.real_event("Bash", {"command": "git status"}),
                                         env_override={"CLAUDE_PROJECT_DIR": r"C:\FakeHome\Elsewhere"})
        self.assertEqual(code, 0)
        self.assertIn(Reason.CONTEXT_PROJECT_DIR_MISMATCH, out)


if __name__ == "__main__":
    unittest.main()
