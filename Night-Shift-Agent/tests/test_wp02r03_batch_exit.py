"""WP02-R03 / NSA-IQA-06: formal batch verdicts and launcher exit codes.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02r03_batch_exit.py <APPROVED_GIT>
"""
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import qa_verdict as V  # noqa: E402

EMPTY = {"active": 0, "total": 3}


def line(name, outcome="ok", reason=None):
    text = f"{name} (__main__.T.{name}) ... {outcome}"
    return text + (f" '{reason}'" if reason is not None else "")


def log(lines, ran=None, final="OK"):
    ran = len(lines) if ran is None else ran
    return "\n".join(lines + ["", "-" * 70, f"Ran {ran} tests in 0.123s", "", final, ""])


ALL_OK = log([line("test_a"), line("test_b"), line("test_c")])


class BatchVerdict(unittest.TestCase):
    def test_x01_all_pass(self):
        self.assertEqual(V.batch_verdict(ALL_OK, 3, 0, False, EMPTY)[0], V.PASS)
        self.assertEqual(V.overall([V.PASS, V.PASS]), (V.PASS, V.EXIT_PASS))

    def test_x02_single_fail(self):
        text = log([line("test_a"), line("test_b", "FAIL"), line("test_c")], final="FAILED (failures=1)")
        status, detail = V.batch_verdict(text, 3, 1, False, EMPTY)
        self.assertEqual((status, detail["failed"]), (V.FAIL, ["test_b"]))
        self.assertEqual(V.overall([V.PASS, status, V.PASS]), (V.FAIL, V.EXIT_FAIL))

    def test_x03_single_error(self):
        text = log([line("test_a"), line("test_b", "ERROR"), line("test_c")], final="FAILED (errors=1)")
        status, detail = V.batch_verdict(text, 3, 1, False, EMPTY)
        self.assertEqual((status, detail["errored"]), (V.ERROR, ["test_b"]))
        self.assertEqual(V.overall([status]), (V.FAIL, V.EXIT_FAIL))

    def test_x04_runner_timeout(self):
        self.assertEqual(V.batch_verdict(ALL_OK, 3, None, True, EMPTY)[0], V.TIMEOUT)
        self.assertEqual(V.overall([V.PASS, V.TIMEOUT]), (V.INCOMPLETE, V.EXIT_INCOMPLETE))
        self.assertEqual(V.overall([V.TIMEOUT, V.FAIL]), (V.FAIL, V.EXIT_FAIL))  # a FAIL is never hidden

    def test_x05_tests_not_run(self):
        text = log([line("test_a"), line("test_b")])
        self.assertEqual(V.batch_verdict(text, 3, 0, False, EMPTY)[0], V.INCOMPLETE)
        mismatch = log([line("test_a"), line("test_b")], ran=3)  # summary claims 3, only 2 lines
        self.assertEqual(V.batch_verdict(mismatch, 3, 0, False, EMPTY)[0], V.INCOMPLETE)

    def test_x06_allowed_not_verified_is_qualified_not_pass(self):
        reason = "symbolic link creation requires a privilege this account lacks"
        text = log([line("test_a"), line("test_n05b", "skipped", reason)], final="OK (skipped=1)")
        allowed = [("test_n05b", "symbolic link creation requires")]
        status, detail = V.batch_verdict(text, 2, 0, False, EMPTY, allowed)
        self.assertEqual(status, V.QUALIFIED)
        self.assertEqual(detail["not_verified"][0]["test"], "test_n05b")
        self.assertEqual(V.overall([V.PASS, status]), (V.QUALIFIED, V.EXIT_QUALIFIED))
        self.assertNotEqual(V.EXIT_QUALIFIED, V.EXIT_PASS)
        self.assertEqual(V.batch_verdict(text, 2, 0, False, EMPTY)[0], V.INCOMPLETE)  # not on the list
        other = [("test_n05b", "different reason")]
        self.assertEqual(V.batch_verdict(text, 2, 0, False, EMPTY, other)[0], V.INCOMPLETE)

    def test_x07_result_missing_or_unparsable(self):
        self.assertEqual(V.batch_verdict(None, 3, 0, False, EMPTY)[0], V.RESULT_MISSING)
        self.assertEqual(V.batch_verdict("garbage without summary", 3, 0, False, EMPTY)[0], V.RESULT_MISSING)
        self.assertEqual(V.batch_verdict("", 3, 0, False, EMPTY)[0], V.RESULT_MISSING)
        self.assertEqual(V.overall([V.PASS, V.RESULT_MISSING]), (V.INCOMPLETE, V.EXIT_INCOMPLETE))

    def test_x08_job_residue_or_unknown(self):
        self.assertEqual(V.batch_verdict(ALL_OK, 3, 0, False, {"active": 1, "total": 3})[0], V.RESIDUE)
        self.assertEqual(V.batch_verdict(ALL_OK, 3, 0, False, None)[0], V.RESIDUE)
        self.assertEqual(V.overall([V.RESIDUE]), (V.FAIL, V.EXIT_FAIL))

    def test_x09_nonzero_exit_with_ok_summary(self):
        self.assertEqual(V.batch_verdict(ALL_OK, 3, 1, False, EMPTY)[0], V.ERROR)

    def test_x10_unexpected_success_and_empty_overall(self):
        text = log([line("test_a", "unexpected success")], final="FAILED (unexpected successes=1)")
        self.assertEqual(V.batch_verdict(text, 1, 1, False, EMPTY)[0], V.FAIL)
        self.assertEqual(V.overall([]), (V.INCOMPLETE, V.EXIT_INCOMPLETE))
        self.assertEqual(V.overall(["SOMETHING_ELSE"]), (V.INCOMPLETE, V.EXIT_INCOMPLETE))

    def test_x11_read_verdict(self):
        with tempfile.TemporaryDirectory(dir=ROOT / "runtime") as tmp:
            path = Path(tmp) / "verdict.json"
            self.assertEqual(V.read_verdict(path)["overall"], V.INCOMPLETE)          # missing
            path.write_text("{not json", encoding="utf-8")
            self.assertEqual(V.read_verdict(path)["overall"], V.INCOMPLETE)          # unparsable
            path.write_text(json.dumps({"overall": "PASS", "exit_code": 0,
                                        "batches": [{"status": "FAIL"}]}), encoding="utf-8")
            self.assertEqual(V.read_verdict(path)["overall"], V.INCOMPLETE)          # inconsistent
            path.write_text(json.dumps({"overall": "QUALIFIED", "exit_code": 4,
                                        "batches": [{"status": "PASS"}, {"status": "QUALIFIED"}]}), encoding="utf-8")
            self.assertEqual(V.read_verdict(path), {"overall": "QUALIFIED", "exit_code": 4})

    def test_x12_formal_launchers_propagate_the_verdict(self):
        formal = ROOT / "independent_qa" / "formal"
        if not formal.exists():
            formal = ROOT  # QA root layout: launchers sit beside src/ and tests/
        for name in ("run_batches.py", "launch_probe.py"):
            source = (formal / name).read_text(encoding="utf-8-sig")
            self.assertIn("import qa_verdict", source, name)
            self.assertIn("settled_active(job)", source, name)
            self.assertTrue(source.rstrip().endswith("raise SystemExit(exit_code)"), name)


if __name__ == "__main__":
    sys.argv[1:] = []
    raise SystemExit(0 if unittest.main(verbosity=2, exit=False).result.wasSuccessful() else 1)
