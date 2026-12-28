"""Developer self-tests for as_hooks.common (fictional data, in memory)."""

import json
import os
import sys
import unittest

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import common  # noqa: E402
from as_hooks.common import (  # noqa: E402
    ASK, DENY, NEUTRAL, Decision, HookInputError, Reason, RootError, RootInfo,
)

FAKE_ROOT = r"C:\FakeHome\文件\工具\Automation Studio"


def _event(**over):
    base = {"hook_event_name": "PreToolUse", "tool_name": "Write",
            "tool_input": {"file_path": FAKE_ROOT + r"\specs\a.md", "content": "x"},
            "cwd": FAKE_ROOT, "session_id": "fictional"}
    base.update(over)
    return base


class ParseEventTests(unittest.TestCase):
    def test_valid_utf8_json(self):
        raw = json.dumps(_event(), ensure_ascii=False).encode("utf-8")
        data = common.parse_event(raw)
        self.assertEqual(data["tool_input"]["file_path"], FAKE_ROOT + r"\specs\a.md")

    def test_bom_is_accepted(self):
        raw = b"\xef\xbb\xbf" + json.dumps(_event()).encode("utf-8")
        self.assertEqual(common.parse_event(raw)["tool_name"], "Write")

    def test_invalid_inputs(self):
        cases = {
            b"\xff\xfe\x00": Reason.INPUT_NOT_UTF8,
            b"{not json": Reason.INPUT_MALFORMED_JSON,
            b"": Reason.INPUT_MALFORMED_JSON,
            b"[1, 2]": Reason.INPUT_NOT_OBJECT,
            b'"text"': Reason.INPUT_NOT_OBJECT,
            b'{"a": 1, "a": 2}': Reason.INPUT_MALFORMED_JSON,
            b'{"x": NaN}': Reason.INPUT_MALFORMED_JSON,
        }
        for raw, code in cases.items():
            with self.subTest(raw=raw):
                with self.assertRaises(HookInputError) as ctx:
                    common.parse_event(raw)
                self.assertEqual(ctx.exception.code, code)

    def test_missing_and_invalid_fields(self):
        for key in ("hook_event_name", "tool_name", "tool_input", "cwd"):
            event = _event()
            del event[key]
            with self.subTest(missing=key):
                with self.assertRaises(HookInputError) as ctx:
                    common.parse_event(json.dumps(event).encode())
                self.assertEqual(ctx.exception.code, Reason.INPUT_MISSING_FIELD)
        for key, value in (("tool_input", "str"), ("cwd", 5), ("tool_name", None), ("hook_event_name", [])):
            with self.subTest(invalid=key):
                with self.assertRaises(HookInputError) as ctx:
                    common.parse_event(json.dumps(_event(**{key: value})).encode())
                self.assertEqual(ctx.exception.code, Reason.INPUT_INVALID_FIELD)

    def test_too_large(self):
        with self.assertRaises(HookInputError) as ctx:
            common.parse_event(b" " * (common.MAX_STDIN_BYTES + 1))
        self.assertEqual(ctx.exception.code, Reason.INPUT_TOO_LARGE)

    def test_require_str_field(self):
        self.assertEqual(common.require_str_field({"command": "x"}, "command"), "x")
        with self.assertRaises(HookInputError):
            common.require_str_field({}, "command")
        with self.assertRaises(HookInputError):
            common.require_str_field({"command": ["x"]}, "command")


class DecisionAndOutputTests(unittest.TestCase):
    def test_decision_rejects_allow_and_unknown_codes(self):
        with self.assertRaises(ValueError):
            Decision("allow", Reason.H1_AUTHORIZED)
        with self.assertRaises(ValueError):
            Decision(DENY, "NOT_A_CODE")

    def test_every_reason_has_fixed_message(self):
        codes = [v for k, v in vars(Reason).items() if k.isupper()]
        self.assertEqual(set(codes), set(common.REASON_MESSAGES))
        for code in codes:
            self.assertNotIn("allow", common.REASON_MESSAGES[code].lower())

    def test_render_neutral_is_silent(self):
        self.assertEqual(common.render(Decision(NEUTRAL, Reason.SHELL_NO_FINDING), "H2"), (0, "", ""))

    def test_render_deny_and_ask(self):
        for verdict, code in ((DENY, Reason.PATH_PROTECTED), (ASK, Reason.SHELL_NESTED_SHELL)):
            with self.subTest(verdict=verdict):
                exit_code, out, err = common.render(Decision(verdict, code), "H1")
                self.assertEqual((exit_code, err), (0, ""))
                payload = json.loads(out)
                spec = payload["hookSpecificOutput"]
                self.assertEqual(spec["hookEventName"], "PreToolUse")
                self.assertEqual(spec["permissionDecision"], verdict)
                self.assertTrue(spec["permissionDecisionReason"].startswith("AS-H1 " + code + ":"))
                self.assertNotIn('"allow"', out)
                self.assertEqual(out, out.encode("ascii").decode("ascii"))

    def test_render_failure(self):
        code, out, err = common.render_failure(Reason.INPUT_MALFORMED_JSON)
        self.assertEqual((code, out), (2, ""))
        self.assertIn("INPUT_MALFORMED_JSON", err)
        code, _, err = common.render_failure("whatever")
        self.assertEqual(code, 2)
        self.assertIn("INTERNAL_ERROR", err)

    def test_decision_line_validation(self):
        self.assertEqual(Decision(DENY, Reason.PY_SYNTAX_ERROR, 3).line, 3)
        self.assertIsNone(Decision(DENY, Reason.PATH_PROTECTED).line)
        for bad in (0, -1, "3", 2.0, True):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    Decision(DENY, Reason.PY_SYNTAX_ERROR, bad)

    def test_render_post(self):
        self.assertEqual(common.render_post(Decision(NEUTRAL, Reason.PY_CHECK_OK), "H4"), (0, "", ""))
        code, out, err = common.render_post(Decision(DENY, Reason.PY_SYNTAX_ERROR, 7), "H4")
        self.assertEqual((code, err), (0, ""))
        payload = json.loads(out)
        self.assertEqual(set(payload), {"decision", "reason"})
        self.assertEqual(payload["decision"], "block")
        self.assertTrue(payload["reason"].startswith("AS-H4 PY_SYNTAX_ERROR:"))
        self.assertTrue(payload["reason"].endswith("(line 7)"))
        self.assertNotIn("allow", out)
        _, out, _ = common.render_post(Decision(DENY, Reason.PATH_OUTSIDE_ROOT), "H4")
        self.assertNotIn("line", json.loads(out)["reason"])
        with self.assertRaises(ValueError):
            common.render_post(Decision(ASK, Reason.PY_CHECK_OK), "H4")

    def test_render_post_failure_is_non_blocking(self):
        code, out, err = common.render_post_failure(Reason.INPUT_MALFORMED_JSON)
        self.assertEqual((code, out), (1, ""))
        self.assertIn("INPUT_MALFORMED_JSON", err)
        self.assertIn("INTERNAL_ERROR", common.render_post_failure("bogus")[2])

    def test_evidence_record_post_tool_use(self):
        record = common.build_evidence_record("H4", "PostToolUse", "Write", Decision(DENY, Reason.PY_SYNTAX_ERROR, 2))
        self.assertEqual(record["event"], "PostToolUse")
        self.assertNotIn("line", record)

    def test_evidence_failure_notice_fixed(self):
        notice = common.evidence_failure_notice()
        self.assertEqual(notice, "AS-HOOK NOTICE EVIDENCE_WRITE_FAILED: "
                                 "evidence record could not be written; decision unchanged\n")

    def test_protected_set_covers_hook_assets(self):
        self.assertIn(("governance", "hook_authorization.json"), common.PROTECTED_FILES)
        self.assertIn(("src", "as_hooks"), common.PROTECTED_PREFIXES)
        self.assertIn(("evidence", "raw"), common.PROTECTED_PREFIXES)
        self.assertIn("hook_events.jsonl", common.PROTECTED_BASENAMES)

    def test_evidence_record_whitelist(self):
        record = common.build_evidence_record("H2", "PreToolUse", "Bash", Decision(DENY, Reason.SHELL_DOWNLOAD))
        self.assertEqual(set(record), {"hook", "event", "tool", "decision", "reason"})
        other = common.build_evidence_record("H2", "Weird", "Custom secret tool", Decision(DENY, Reason.SHELL_DOWNLOAD))
        self.assertEqual((other["event"], other["tool"]), ("<other>", "<other>"))


class RootAndContextTests(unittest.TestCase):
    def setUp(self):
        self.root = RootInfo.from_path(FAKE_ROOT)

    def test_rootinfo_component_comparison(self):
        same = RootInfo.from_path(r"c:/fakehome/文件/工具/AUTOMATION STUDIO/")
        self.assertTrue(self.root.same_as(same))
        collision = RootInfo.from_path(FAKE_ROOT + "2")
        self.assertFalse(self.root.contains(collision.drive, collision.parts))
        child = RootInfo.from_path(FAKE_ROOT + r"\specs")
        self.assertTrue(self.root.contains(child.drive, child.parts))
        other_drive = RootInfo.from_path("D" + FAKE_ROOT[1:])
        self.assertFalse(self.root.contains(other_drive.drive, other_drive.parts))

    def test_rootinfo_rejects_invalid(self):
        for bad in ("", "relative\\path", r"\\server\share\x", "C:", "C:\\", "C:rel", None, "C:\\a\x00b"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    RootInfo.from_path(bad)

    def test_check_context(self):
        env = {"CLAUDE_PROJECT_DIR": FAKE_ROOT}
        self.assertIsNone(common.check_context(_event(), env, self.root))
        self.assertIsNone(common.check_context(_event(cwd=FAKE_ROOT + r"\specs"), env, self.root))
        cases = [
            ({}, _event(), Reason.CONTEXT_PROJECT_DIR_MISSING),
            ({"CLAUDE_PROJECT_DIR": ""}, _event(), Reason.CONTEXT_PROJECT_DIR_MISSING),
            ({"CLAUDE_PROJECT_DIR": FAKE_ROOT + "2"}, _event(), Reason.CONTEXT_PROJECT_DIR_MISMATCH),
            ({"CLAUDE_PROJECT_DIR": "relative"}, _event(), Reason.CONTEXT_PROJECT_DIR_MISMATCH),
            (env, _event(cwd="not absolute"), Reason.CONTEXT_CWD_INVALID),
            (env, _event(cwd=r"C:\Windows"), Reason.CONTEXT_CWD_OUTSIDE),
            (env, _event(cwd=FAKE_ROOT + " Copy"), Reason.CONTEXT_CWD_OUTSIDE),
        ]
        for env_case, event, code in cases:
            with self.subTest(code=code, env=env_case, cwd=event["cwd"]):
                self.assertEqual(common.check_context(event, env_case, self.root), code)

    def test_trusted_root_from_program_location(self):
        info = common.trusted_root_info()
        self.assertTrue(info.same_as(RootInfo.from_path(_ROOT)))

    def test_trusted_root_rejects_unexpected_layout(self):
        with self.assertRaises(RootError):
            common.trusted_root_info(os.path.abspath(__file__))


if __name__ == "__main__":
    unittest.main()
