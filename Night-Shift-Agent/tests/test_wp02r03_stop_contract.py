"""WP02-R03: stop contract (K4), detection observation (K5), timing fields (P-01) and fault injection.

Contracts (see Evidence\\WP02-R03\\STOP_CONTRACT.md):
  K4  product safety : stage timer start -> Supervisor observed the Job empty  < 5.0 s
  K5  detection      : latency after the 4.85 s detection deadline is measured directly
                       and is never negative; its tolerance is PENDING a formal decision,
                       so no numeric tolerance is asserted here.
  E2E performance    : the original MQ038 assertion (whole Supervisor run < 5.4 s) stays in
                       tests/test_wp03.py unchanged and is not part of this file.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02r03_stop_contract.py <APPROVED_GIT>
"""
import json
from pathlib import Path
import sys
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
import test_wp03  # noqa: E402  (reads the Git path from sys.argv[1]; fixtures only)
from test_wp03 import wp03  # noqa: E402
import execution_job  # noqa: E402

K4_LIMIT_SECONDS = 5.0
ORDER = ("supervisor_start", "worker_resumed", "child_started", "detected", "stop_command",
         "job_zero_confirmed", "worker_handle_done", "receipt_published", "finished", "supervisor_end")
# Fixtures only: copy WP03Tests helpers without inheriting any of its test_ methods.
Fixtures = type("Fixtures", (unittest.TestCase,),
                {k: v for k, v in vars(test_wp03.WP03Tests).items()
                 if not k.startswith("test_") and k not in ("__dict__", "__weakref__")})


def fail_once(original, error):
    """Wrap a Job method so its first call raises `error` and later calls behave normally."""
    state = {"calls": 0}

    def wrapper(self, *args, **kwargs):
        state["calls"] += 1
        if state["calls"] == 1:
            raise error
        return original(self, *args, **kwargs)
    return wrapper


class StopContract(Fixtures):
    def raw(self, run, mode="child-timeout", hard_limit=30):
        observed = wp03.supervise(self.db, self.runtime, run, mode, hard_limit)
        self.detail.append(observed)
        return observed

    def assert_k4(self, obs):
        self.assertEqual(obs["reason"], "child_timeout")
        self.assertEqual(obs["job"]["active"], 0)
        self.assertEqual(obs["timing_version"], 1)
        self.assertIsNotNone(obs["child_to_job_zero_seconds"])
        self.assertLess(obs["child_to_job_zero_seconds"], K4_LIMIT_SECONDS)

    def assert_ordered(self, events):
        seen = [events[k] for k in ORDER if events[k] is not None]
        self.assertEqual(seen, sorted(seen))

    def test_r03a_k4_stage_timer_to_job_zero_below_5s(self):
        obs = self.raw(self.requested("a"))
        self.assert_k4(obs)
        ev = obs["timing"]["events"]
        self.assert_ordered(ev)
        for name in ORDER:
            self.assertIsNotNone(ev[name], name)
        # P-01: the legacy field still includes the worker-handle wait; the new one stops at Job zero.
        self.assertLessEqual(obs["child_to_job_zero_seconds"], obs["child_to_stop_seconds"])
        self.assertEqual(obs["timing"]["clock"], "QueryPerformanceCounter()")

    def test_r03b_k5_detection_latency_measured_against_4_85(self):
        obs = self.raw(self.requested("a"))
        ev = obs["timing"]["events"]
        latency = obs["detection_latency_seconds"]
        self.assertIsNotNone(latency)
        self.assertGreaterEqual(latency, 0)
        self.assertAlmostEqual(ev["detected"] - ev["child_started"] - wp03.CHILD_DETECTION_SECONDS, latency, places=3)
        self.assertEqual(wp03.CHILD_DETECTION_SECONDS, 4.85)

    def test_r03c_fault_real_stop_after_5s_fails_k4(self):
        original = execution_job.Job.stop

        def late_stop(job, seconds):
            time.sleep(0.4)  # the stage child really keeps running past the 5 s contract
            return original(job, seconds)
        with patch.object(execution_job.Job, "stop", late_stop):
            obs = self.raw(self.requested("a"))
        self.assertEqual(obs["job"]["active"], 0)
        self.assertGreaterEqual(obs["child_to_job_zero_seconds"], K4_LIMIT_SECONDS)
        with self.assertRaises(AssertionError):
            self.assert_k4(obs)

    def test_r03d_job_zero_separated_from_worker_handle_wait(self):
        original = wp03.wait_exit

        def slow_wait(handle, seconds):
            time.sleep(0.3)
            return original(handle, seconds)
        with patch.object(wp03, "wait_exit", slow_wait):
            obs = self.raw(self.requested("a"))
        self.assert_k4(obs)
        ev = obs["timing"]["events"]
        self.assertGreaterEqual(ev["worker_handle_done"] - ev["job_zero_confirmed"], 0.29)
        self.assertGreaterEqual(obs["child_to_stop_seconds"] - obs["child_to_job_zero_seconds"], 0.29)

    def assert_unconfirmed(self, obs, run):
        self.assertEqual(obs["reason"], "stop_unconfirmed")
        self.assertIsNone(obs["job"])
        self.assertIsNone(obs["child_to_job_zero_seconds"])
        self.assertIsNone(obs["timing"]["events"]["job_zero_confirmed"])
        current = wp03.row(self.db, run)
        self.assertEqual(current["stop_reason"], "stop_unconfirmed")
        self.assertNotEqual(current["status"], "completed")
        self.assertEqual(current["cleanup"], "unconfirmed")

    def test_r03e_fault_job_not_empty_is_never_reported_as_zero(self):
        run = self.requested("a")
        with patch.object(execution_job.Job, "stop", fail_once(execution_job.Job.stop, TimeoutError("Job not empty"))):
            obs = self.raw(run)
        self.assert_unconfirmed(obs, run)

    def test_r03f_fault_job_query_failure(self):
        run = self.requested("a")
        with patch.object(execution_job.Job, "counts", fail_once(execution_job.Job.counts, OSError("query failed"))):
            obs = self.raw(run)
        self.assert_unconfirmed(obs, run)

    def test_r03g_fault_stop_command_failure(self):
        run = self.requested("a")
        with patch.object(execution_job.Job, "stop", fail_once(execution_job.Job.stop, OSError(5, "TerminateJobObject failed"))):
            obs = self.raw(run)
        self.assert_unconfirmed(obs, run)

    def test_r03h_worker_timeout_timing(self):
        obs = self.raw(self.requested("b"), "hang", 1.5)
        self.assertEqual(obs["reason"], "worker_timeout")
        self.assertEqual(obs["job"]["active"], 0)
        ev = obs["timing"]["events"]
        self.assertIsNone(ev["child_started"])              # never started: not filled with 0
        self.assertIsNone(obs["child_to_job_zero_seconds"])
        self.assertIsNotNone(ev["job_zero_confirmed"])
        self.assertGreaterEqual(obs["detection_latency_seconds"], 0)
        self.assert_ordered(ev)


    def test_r03j_supervisor_thread_priority_raised_only_while_supervising(self):
        import ctypes
        kernel = ctypes.WinDLL("kernel32")
        kernel.GetCurrentThread.restype = ctypes.c_void_p
        thread = ctypes.c_void_p(kernel.GetCurrentThread())
        before = kernel.GetThreadPriority(thread)
        during = []
        observed = wp03.supervise(self.db, self.runtime, self.requested("b"), "hang", 1.5,
                                  lambda detected: during.append(kernel.GetThreadPriority(thread)))
        self.detail.append(observed)
        self.assertEqual(observed["reason"], "worker_timeout")
        self.assertEqual(during, [wp03.THREAD_PRIORITY_HIGHEST])
        self.assertEqual(kernel.GetThreadPriority(thread), before)
        # WP02-R05: the priority state gained status fields; the original four values are still required.
        state = observed["supervisor_priority"]
        self.assertEqual({k: state[k] for k in ("requested", "raised", "before", "restored")},
                         {"requested": "THREAD_PRIORITY_HIGHEST", "raised": True, "before": before, "restored": True})
        self.assertEqual((state["status"], state["needs_review"]), ("restored", False))
        self.assertNotIn("needs_review", observed)


class PollDeadline(unittest.TestCase):
    def test_r03i_poll_never_sleeps_past_a_deadline(self):
        poll = wp03.next_poll
        self.assertEqual(poll(10.0, 0.0, 30.0, None), wp03.POLL_SECONDS)
        self.assertAlmostEqual(poll(10.0, 0.0, 30.0, 5.2), 0.035)           # deadline 10.05 is later than one poll
        self.assertAlmostEqual(poll(10.04, 0.0, 30.0, 5.2), 0.01, places=6)  # wake exactly at 4.85 s
        self.assertAlmostEqual(poll(1.49, 0.0, 1.5, None), 0.01, places=6)   # worker hard limit
        self.assertEqual(poll(10.0499999, 0.0, 30.0, 5.2), 0.001)            # never a busy spin
        self.assertEqual(wp03.POLL_SECONDS, 0.035)


if __name__ == "__main__":
    sys.argv[1:] = []
    outcome = unittest.main(verbosity=2, exit=False).result
    (ROOT / "evidence" / ("wp02r03-stop-observations-" + uuid4().hex[:8] + ".json")).write_text(
        json.dumps({"tests": outcome.testsRun, "fail": len(outcome.failures), "error": len(outcome.errors),
                    "skip": len(outcome.skipped), "observations": test_wp03.RESULTS}, indent=2), encoding="utf-8")
    raise SystemExit(0 if outcome.wasSuccessful() else 1)
