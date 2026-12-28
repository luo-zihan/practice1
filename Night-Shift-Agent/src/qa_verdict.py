"""NSA-IQA-06: formal verdicts and exit codes for QA batch launchers.

A batch is a single unittest file run by batch_child.py. Its verdict is derived from the
batch log (unittest verbosity=2), the child exit code, the hard-timeout flag and the final
Job counts. Only an explicitly listed skip may count as a qualified NOT VERIFIED result.

Exit codes of the formal launchers (run_batches.py, launch_probe.py):
  0  PASS            every batch PASS
  4  QUALIFIED       every batch PASS or QUALIFIED, at least one QUALIFIED (allowed NOT VERIFIED only)
  1  FAIL            at least one FAIL / ERROR / unexpected outcome / non-zero exit / residue
  5  INCOMPLETE      no FAIL/ERROR, but a timeout, missing/unparsable result or tests not run
The gate uses 2 (usage) and 3 (refused); these are never produced here.
"""
import json
from pathlib import Path
import re

EXIT_PASS, EXIT_FAIL, EXIT_QUALIFIED, EXIT_INCOMPLETE = 0, 1, 4, 5
PASS, QUALIFIED, FAIL, ERROR, TIMEOUT, INCOMPLETE, RESULT_MISSING, RESIDUE = (
    "PASS", "QUALIFIED", "FAIL", "ERROR", "TIMEOUT", "INCOMPLETE", "RESULT_MISSING", "JOB_RESIDUE")
FAILURE_STATES = frozenset((FAIL, ERROR, RESIDUE))
INCOMPLETE_STATES = frozenset((TIMEOUT, INCOMPLETE, RESULT_MISSING))
LINE = re.compile(r"^(?P<name>test\w*) \((?P<where>[\w.]+)\) \.\.\. (?P<outcome>ok|FAIL|ERROR|skipped|expected failure|unexpected success)(?: '(?P<reason>.*)')?$")
RAN = re.compile(r"^Ran (\d+) tests? in ", re.M)
FINAL = re.compile(r"^(OK|FAILED)\b.*$", re.M)


def parse_log(text):
    """Per-test outcomes from a unittest verbosity=2 log, or None when the log is absent."""
    if text is None:
        return None
    tests = [m.groupdict() for m in map(LINE.match, text.splitlines()) if m]
    ran = RAN.findall(text)
    final = FINAL.findall(text)
    return {"tests": tests, "ran": int(ran[-1]) if ran else None, "final": final[-1] if final else None}


def batch_verdict(log_text, expected, exit_code, timed_out, job, allowed_not_verified=()):
    """Return (status, detail). allowed_not_verified: iterable of (test_name, reason_substring)."""
    parsed = parse_log(log_text)
    detail = {"expected": expected, "exit": exit_code, "timed_out": bool(timed_out), "job": job}
    if timed_out:
        return TIMEOUT, detail
    if parsed is None or parsed["ran"] is None or parsed["final"] is None:
        detail["reason"] = "result log missing or summary unparsable"
        return RESULT_MISSING, detail
    outcomes = {}
    for t in parsed["tests"]:
        outcomes.setdefault(t["outcome"], []).append(t["name"])
    counted = len(parsed["tests"])
    detail.update({"ran": parsed["ran"], "final": parsed["final"], "counted": counted,
                   "outcomes": {k: len(v) for k, v in outcomes.items()}})
    if job is None or not isinstance(job, dict) or job.get("active") != 0:
        detail["reason"] = "batch Job not confirmed empty"
        return RESIDUE, detail
    failed = outcomes.get("FAIL", []) + outcomes.get("unexpected success", []) + outcomes.get("expected failure", [])
    if failed:
        detail["failed"] = failed
        return FAIL, detail
    if outcomes.get("ERROR"):
        detail["errored"] = outcomes["ERROR"]
        return ERROR, detail
    if exit_code != 0 or parsed["final"] != "OK":
        detail["reason"] = "non-zero exit or FAILED summary without a per-test failure line"
        return ERROR, detail
    if parsed["ran"] != expected or counted != parsed["ran"]:
        detail["reason"] = "tests not run as expected or per-test lines do not match the summary"
        return INCOMPLETE, detail
    allowed = tuple(allowed_not_verified)
    not_verified, unexpected_skips = [], []
    for t in parsed["tests"]:
        if t["outcome"] != "skipped":
            continue
        if any(t["name"] == name and reason in (t["reason"] or "") for name, reason in allowed):
            not_verified.append({"test": t["name"], "reason": t["reason"]})
        else:
            unexpected_skips.append(t["name"])
    if unexpected_skips:
        detail["reason"] = "skipped tests not on the approved NOT VERIFIED list"
        detail["skipped"] = unexpected_skips
        return INCOMPLETE, detail
    if not_verified:
        detail["not_verified"] = not_verified
        return QUALIFIED, detail
    return PASS, detail


def overall(statuses):
    """Overall (verdict, exit code) for a list of batch statuses. An empty list is INCOMPLETE."""
    statuses = list(statuses)
    if not statuses:
        return INCOMPLETE, EXIT_INCOMPLETE
    if any(s in FAILURE_STATES for s in statuses):
        return FAIL, EXIT_FAIL
    if any(s in INCOMPLETE_STATES or s not in (PASS, QUALIFIED) for s in statuses):
        return INCOMPLETE, EXIT_INCOMPLETE
    if any(s == QUALIFIED for s in statuses):
        return QUALIFIED, EXIT_QUALIFIED
    return PASS, EXIT_PASS


def read_verdict(path):
    """Read a verdict.json written by a formal launcher. Missing or unparsable -> INCOMPLETE."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        verdict, code = data["overall"], data["exit_code"]
        statuses = [b["status"] for b in data["batches"]]
    except (OSError, ValueError, KeyError, TypeError):
        return {"overall": INCOMPLETE, "exit_code": EXIT_INCOMPLETE, "reason": "verdict file missing or unparsable"}
    if (verdict, code) != overall(statuses):
        return {"overall": INCOMPLETE, "exit_code": EXIT_INCOMPLETE, "reason": "verdict file inconsistent with batch statuses"}
    return {"overall": verdict, "exit_code": code}
