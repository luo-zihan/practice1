"""WP02-R05 (PR-1, PR-2, PR-3, PR-6): Supervisor thread priority guard.
Low-load unit tests with a substituted priority API; no process is started.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02r05_priority.py <APPROVED_GIT>
"""
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import wp03  # noqa: E402

HIGHEST = wp03.THREAD_PRIORITY_HIGHEST


class FakeApi:
    """Tracks one thread's priority. `results` scripts successive set() outcomes (default True)."""

    def __init__(self, current=0, results=None, log=None):
        self.current, self.results, self.calls = current, list(results or []), log if log is not None else []

    def get(self):
        return self.current

    def set(self, value):
        self.calls.append(value)
        ok = self.results.pop(0) if self.results else True
        if ok:
            self.current = value
        return ok


def factory(api):
    return lambda: wp03.SupervisorPriority(api_factory=lambda: api)


class Base(unittest.TestCase):
    def setUp(self):
        self.addCleanup(wp03.UNRESTORED_PRIORITY_THREADS.clear)
        self.problems = []
        self.enterContext(patch.object(wp03, "record_priority_problem",
                                       lambda db, run_id, state: self.problems.append((run_id, dict(state)))))

    def claimed(self, api, outcome):
        def body(*args):
            if isinstance(outcome, BaseException):
                raise outcome
            return dict(outcome)
        with patch.object(wp03, "_supervise_claimed", body):
            return wp03.supervise_claimed(None, None, "run-1", "w", "normal", 30, None, priority_factory=factory(api))


class PriorityGuard(Base):
    def test_p01_normal_restore(self):
        api = FakeApi(0)
        result = self.claimed(api, {"reason": "normal"})
        state = result["supervisor_priority"]
        self.assertEqual((state["status"], state["raised"], state["restored"], state["before"]), ("restored", True, True, 0))
        self.assertEqual(api.calls, [HIGHEST, 0])
        self.assertEqual(api.current, 0)
        self.assertNotIn("needs_review", result)

    def test_p02_exception_restores_and_reports(self):
        api = FakeApi(0)
        with self.assertRaises(RuntimeError) as caught:
            self.claimed(api, RuntimeError("injected"))
        self.assertEqual(api.current, 0)
        self.assertTrue(any('"status": "restored"' in note for note in caught.exception.__notes__))

    def test_p03_cancel_restores(self):
        api = FakeApi(0)
        result = self.claimed(api, {"reason": "cancel"})
        self.assertEqual((result["reason"], result["supervisor_priority"]["status"], api.current), ("cancel", "restored", 0))

    def test_p04_abnormal_exit_restores(self):
        api = FakeApi(1)
        with self.assertRaises(KeyboardInterrupt) as caught:
            self.claimed(api, KeyboardInterrupt())
        self.assertEqual(api.current, 1)
        self.assertTrue(any("supervisor_priority=" in note for note in caught.exception.__notes__))

    def test_p05_raise_failure_supervises_unchanged(self):
        api = FakeApi(0, results=[False])
        result = self.claimed(api, {"reason": "normal"})
        state = result["supervisor_priority"]
        self.assertEqual((state["status"], state["raised"], state["restored"], state["needs_review"]),
                         ("raise_failed", False, None, False))
        self.assertEqual(api.calls, [HIGHEST])  # no restore attempted for a change that never happened
        self.assertEqual(result["reason"], "normal")

    def test_p06_query_failure_and_unavailable_change_nothing(self):
        api = FakeApi(None)
        self.assertEqual(self.claimed(api, {"reason": "normal"})["supervisor_priority"]["status"], "query_failed")
        self.assertEqual(api.calls, [])

        def broken():
            raise OSError("kernel32 unavailable")
        guard = wp03.SupervisorPriority(api_factory=broken)
        self.assertEqual(guard.raise_()["status"], "unavailable")
        self.assertEqual(guard.restore()["status"], "unavailable")

    def test_p07_restore_failure_is_not_normal_and_isolates_thread(self):
        api = FakeApi(0, results=[True, False, False])
        result = self.claimed(api, {"reason": "normal", "job": {"active": 0}})
        state = result["supervisor_priority"]
        self.assertEqual((state["status"], state["restored"], state["restore_attempts"], state["needs_review"]),
                         ("restore_failed", False, 2, True))
        self.assertTrue(result["needs_review"])
        self.assertEqual(result["job"], {"active": 0})          # the stop outcome itself is untouched
        self.assertEqual([p[0] for p in self.problems], ["run-1"])  # durable trace requested
        self.assertIn(threading.get_ident(), wp03.UNRESTORED_PRIORITY_THREADS)
        # The affected thread takes no further supervision, and nothing is touched before refusing.
        self.assertEqual(wp03.supervise(None, None, "run-2"),
                         {"started": False, "reason": "supervisor_thread_priority_unrestored"})

    def test_p08_restore_succeeds_on_retry(self):
        api = FakeApi(0, results=[True, False, True])
        state = self.claimed(api, {"reason": "normal"})["supervisor_priority"]
        self.assertEqual((state["status"], state["restore_attempts"], api.current), ("restored", 2, 0))
        self.assertNotIn(threading.get_ident(), wp03.UNRESTORED_PRIORITY_THREADS)

    def test_p09_already_at_or_above_is_never_lowered(self):
        for before in (HIGHEST, 15):
            api = FakeApi(before)
            state = self.claimed(api, {"reason": "normal"})["supervisor_priority"]
            self.assertEqual((state["status"], state["raised"], api.calls, api.current),
                             ("already_at_or_above", False, [], before))

    def test_p10_nested_calls_restore_in_order(self):
        api = FakeApi(0)
        outer = wp03.SupervisorPriority(api_factory=lambda: api)
        outer.raise_()
        inner = wp03.SupervisorPriority(api_factory=lambda: api)
        self.assertEqual(inner.raise_()["status"], "already_at_or_above")  # inner sees HIGHEST, changes nothing
        self.assertEqual(inner.restore()["status"], "already_at_or_above")
        self.assertEqual(api.current, HIGHEST)
        self.assertEqual(outer.restore()["status"], "restored")
        self.assertEqual((api.calls, api.current), ([HIGHEST, 0], 0))

    def test_p11_repeated_supervisions_each_restore(self):
        log = []
        for _ in range(3):
            api = FakeApi(0, log=log)
            self.assertEqual(self.claimed(api, {"reason": "normal"})["supervisor_priority"]["status"], "restored")
        self.assertEqual(log, [HIGHEST, 0] * 3)

    def test_p12_isolation_is_per_thread(self):
        wp03.UNRESTORED_PRIORITY_THREADS.add(threading.get_ident())
        seen = {}

        def other():
            try:
                wp03.supervise(None, None, "run-3", hard_limit=0)  # passes the priority check, then rejects the limit
            except ValueError as exc:
                seen["error"] = str(exc)
        t = threading.Thread(target=other)
        t.start(); t.join(10)
        self.assertEqual(seen, {"error": "invalid supervisor maximum"})
        self.assertFalse(wp03.supervise(None, None, "run-4")["started"])

    def test_p13_restore_is_idempotent(self):
        api = FakeApi(0)
        guard = wp03.SupervisorPriority(api_factory=lambda: api)
        guard.raise_()
        guard.restore(); guard.restore()
        self.assertEqual(api.calls, [HIGHEST, 0])


class RealApiSmoke(unittest.TestCase):
    def test_p14_real_thread_priority_raise_and_restore(self):
        api = wp03.ThreadPriorityApi()
        before = api.get()
        guard = wp03.SupervisorPriority()
        state = guard.raise_()
        if before is not None and before < HIGHEST:
            self.assertEqual((state["status"], api.get()), ("raised", HIGHEST))
        self.assertIn(guard.restore()["status"], ("restored", "already_at_or_above", "query_failed"))
        self.assertEqual(api.get(), before)


if __name__ == "__main__":
    sys.argv[1:] = []
    raise SystemExit(0 if unittest.main(verbosity=2, exit=False).result.wasSuccessful() else 1)
