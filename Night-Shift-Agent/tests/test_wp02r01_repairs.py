"""NSA-DAY3-WP02-R01 targeted tests for NSA-IQA-01..04.

Synthetic fixtures only, all under a temporary directory in runtime. No real
home directory, user repository, credential or personal data is used.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02r01_repairs.py <APPROVED_GIT>
"""
import _winapi
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import execution_job  # noqa: E402
import git_boundary  # noqa: E402
import inspector  # noqa: E402
import qa_policy  # noqa: E402
import qa_runner  # noqa: E402
import wp01  # noqa: E402
import workspace_guard as ws  # noqa: E402

GIT = sys.argv[1]
sys.argv[1:] = []
IDENT = ("-c", "user.name=NSA-Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false")
GOOD_TRANSCRIPT = json.dumps(dict(protocol=1, cases=qa_runner.PLAN, mode="normal"))


def fingerprint(root):
    found = {}
    for directory, _, names in os.walk(root):
        for name in names:
            path = Path(directory) / name
            found[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return found


def git_calls(spy):
    return [c for c in spy.call_args_list if Path(c.args[0]).name.lower() == "git.exe"]


class Fixture(unittest.TestCase):
    def setUp(self):
        (ROOT / "runtime").mkdir(exist_ok=True)
        self.tmp = Path(self.enterContext(tempfile.TemporaryDirectory(dir=ROOT / "runtime")))
        self.enterContext(patch.object(wp01, "RUNTIME", self.tmp))
        self.git = self.enterContext(wp01.trusted_tool("git", GIT))

    def repo(self, path, extra=None):
        path.mkdir(parents=True, exist_ok=True)
        (path / "hello.txt").write_text("fictional", encoding="utf-8")
        git_boundary.command(self.git, path, "init", "--template=")
        git_boundary.command(self.git, path, "add", "--", "hello.txt")
        git_boundary.command(self.git, path, *IDENT, "commit", "-m", "Synthetic fixture")
        if extra:
            with (path / ".git" / "config").open("a", encoding="utf-8") as stream:
                stream.write(extra)
        return path

    def spy(self):
        return self.enterContext(patch.object(inspector, "run_in_windows_job", wraps=inspector.run_in_windows_job))


class IQA01ProbeBoundary(Fixture):
    def setUp(self):
        super().setUp()
        self.outer = self.repo(self.tmp / "outer", "[nsa]\n\tsentinel = outer-config\n")
        (self.outer / "inner").mkdir()
        self.before = fingerprint(self.outer)

    def test_r01a_ancestor_marker_refused_without_git(self):
        spy = self.spy()
        result = git_boundary.preflight(self.outer / "inner" / "qa", self.git)
        self.assertEqual((result["allowed"], result["reason"], result["git_started"]),
                         (False, "outer_repository_marker", False))
        self.assertEqual(git_calls(spy), [])
        self.assertEqual(fingerprint(self.outer), self.before)

    def test_r01b_unsafe_path_refused_before_git(self):
        link = self.tmp / "link"
        _winapi.CreateJunction(str(self.outer), str(link))
        try:
            spy = self.spy()
            self.assertEqual(git_boundary.preflight(link / "qa", self.git)["reason"], "location_unverifiable")
            self.assertEqual(git_calls(spy), [])
        finally:
            os.rmdir(link)

    def test_r01c_protected_overlap_refused_without_git(self):
        clean = self.tmp / "clean"
        clean.mkdir()
        spy = self.spy()
        self.assertEqual(git_boundary.preflight(clean, self.git, protected=[self.tmp])["reason"], "protected_location")
        self.assertEqual(git_calls(spy), [])

    def test_r01d_inspector_repository_probe_governed(self):
        sha = hashlib.sha256(Path(GIT).read_bytes()).hexdigest()
        trust = {"version": 1, "tools": {"git": {"path": GIT, "source": "fixture", "sha256": sha}}}
        inside = self.outer / "inner" / "rt"
        clean = self.tmp / "clean-rt"
        for runtime in (inside, clean):
            runtime.mkdir()
            (runtime / "tool_trust.json").write_text(json.dumps(trust), encoding="utf-8")
        self.before = fingerprint(self.outer)
        with patch.object(inspector, "ROOT", inside):
            spy = self.spy()
            evidence, output = inspector.run_command("git_repo")
            self.assertEqual((evidence["source"], output.strip()), ("repository marker", "true"))
            self.assertEqual(git_calls(spy), [])
            spy.reset_mock()
            inspector.run_command("git_version")
            version_call = git_calls(spy)[0]
            self.assertNotIn("-C", version_call.args[1])
            self.assertIsNotNone(version_call.kwargs["extra_env"]["GIT_CEILING_DIRECTORIES"])
        with patch.object(inspector, "ROOT", clean):
            spy = self.spy()
            evidence, output = inspector.run_command("git_repo")
            call = git_calls(spy)[0]
            self.assertEqual(call.kwargs["extra_env"]["GIT_CEILING_DIRECTORIES"], str(clean.parent))
            self.assertEqual(evidence["exit_code"], 128)
        self.assertEqual(fingerprint(self.outer), self.before)

    def test_r01e_authorized_location_still_probed_bounded(self):
        clean = self.tmp / "authorized"
        clean.mkdir()
        spy = self.spy()
        result = git_boundary.preflight(clean, self.git)
        self.assertTrue(result["allowed"], result)
        calls = git_calls(spy)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0].kwargs["extra_env"]["GIT_CEILING_DIRECTORIES"], str(clean.parent))


class IQA02PolicyBeforeGit(Fixture):
    def refused(self, path, reason):
        spy = self.spy()
        with self.assertRaises(git_boundary.BoundaryError) as caught:
            git_boundary.verify_repository(self.git, path)
        self.assertEqual(caught.exception.reason, reason)
        self.assertEqual(git_calls(spy), [], "a Git process started before the policy refusal")

    def test_r02a_external_include_refused_before_git(self):
        other = self.tmp / "other"
        other.mkdir()
        external = self.tmp / "external.cfg"
        external.write_text(f"[core]\n\tworktree = {other.as_posix()}\n", encoding="utf-8")
        repo = self.repo(self.tmp / "include", f"[include]\n\tpath = {external.as_posix()}\n")
        before = fingerprint(self.tmp)
        self.refused(repo, "repository_configuration_rejected")
        spy = self.spy()
        with self.assertRaises(ValueError):
            ws.validate_git(self.git, repo, [Path("hello.txt")])
        self.assertEqual(git_calls(spy), [])
        self.assertEqual(fingerprint(self.tmp), before)

    def test_r02b_unapproved_keys_and_sections(self):
        for name, extra in (("worktree", "\tworktree = C:/elsewhere\n"), ("section", "[nsa]\n\tx = 1\n"),
                            ("includeif", "[includeIf \"gitdir:C:/\"]\n\tpath = x.cfg\n"),
                            ("continued", "\tbare = false \\\n"), ("bare", "\tbare = true\n")):
            with self.subTest(name=name):
                self.refused(self.repo(self.tmp / name, extra), "repository_configuration_rejected")

    def test_r02c_gitfile_and_admin_reparse(self):
        target = self.repo(self.tmp / "target")
        redirect = self.tmp / "redirect"
        redirect.mkdir()
        (redirect / ".git").write_text(f"gitdir: {(target / '.git').as_posix()}\n", encoding="utf-8")
        self.refused(redirect, "repository_redirect_rejected")
        junction = self.tmp / "junction"
        junction.mkdir()
        _winapi.CreateJunction(str(target / ".git"), str(junction / ".git"))
        try:
            self.refused(junction, "repository_path_unsafe")
        finally:
            os.rmdir(junction / ".git")
        inner = self.repo(self.tmp / "inner-reparse")
        _winapi.CreateJunction(str(self.tmp), str(inner / ".git" / "refs" / "escape"))
        try:
            self.refused(inner, "repository_reparse_rejected")
        finally:
            os.rmdir(inner / ".git" / "refs" / "escape")

    def test_r02d_alternates_and_head(self):
        alt = self.repo(self.tmp / "alternates")
        (alt / ".git" / "objects" / "info" / "alternates").write_text("C:/elsewhere/objects\n", encoding="utf-8")
        self.refused(alt, "repository_configuration_rejected")
        head = self.repo(self.tmp / "head")
        (head / ".git" / "HEAD").write_text("ref: ../../outside\n", encoding="utf-8")
        self.refused(head, "repository_configuration_rejected")

    def test_r02f_identity_binding_checks_gits_answer(self):
        # Defense in depth behind the policy: if Git ever resolved another root, refuse.
        repo = self.repo(self.tmp / "bound")
        other = self.repo(self.tmp / "other")
        top, admin = repo.as_posix(), (repo / ".git").as_posix()
        answers = {
            "repository_identity_mismatch": f"{other.as_posix()}\n{admin}\n{admin}\nfalse\n",
            "repository_identity_unverified": f"{top}\n{admin}\n{admin}\ntrue\n",
        }
        for reason, answer in answers.items():
            with self.subTest(reason=reason), \
                    patch.object(git_boundary, "run", return_value=("ok", 0, answer.encode())):
                with self.assertRaises(git_boundary.BoundaryError) as caught:
                    git_boundary.verify_repository(self.git, repo)
                self.assertEqual(caught.exception.reason, reason)
        with patch.object(git_boundary, "run", return_value=("ok", 0, b"garbage")), \
                self.assertRaises(git_boundary.BoundaryError):
            git_boundary.verify_repository(self.git, repo)

    def test_r02e_normal_repository_verified(self):
        repo = self.repo(self.tmp / "normal")
        spy = self.spy()
        self.assertEqual(git_boundary.verify_repository(self.git, repo), git_boundary._identity(repo))
        self.assertEqual(len(git_calls(spy)), 1)


class IQA03QAGovernance(Fixture):
    def setUp(self):
        super().setUp()
        self.entry = (b"from pathlib import Path\n"
                      b"Path(__file__).parent.joinpath('entry-ran.txt').write_text(str(globals().get('__nsa_qa_gate__')))\n")
        self.child = b"print('child')\n"
        self.policy = qa_policy.Policy(
            evidence_root=self.tmp / "Evidence", qa_parent=self.tmp,
            qa_name=re.compile(r"NSA-QA-[A-Za-z0-9._-]{1,60}\Z"),
            protected=(self.tmp / "NSA-QA-Protected",),
            launchers={"entry.py": hashlib.sha256(self.entry).hexdigest(),
                       "child.py": hashlib.sha256(self.child).hexdigest()},
            entry=frozenset(("entry.py",)), arguments={"entry.py": ()})
        (self.tmp / "Evidence" / "run").mkdir(parents=True)
        self.q = self.layout(self.tmp / "NSA-QA-Test")

    def layout(self, top):
        mvp = top / "NSA-MVP"
        q = mvp / "independent_qa" / "x"
        for base in (mvp, q):
            for folder, name in (("src", "a.py"), ("tests", "t.py")):
                (base / folder).mkdir(parents=True, exist_ok=True)
                (base / folder / name).write_text("fixture = 1\n", encoding="utf-8")
        (q / "entry.py").write_bytes(self.entry)
        (q / "child.py").write_bytes(self.child)
        return q

    def gate(self, q, evidence, launcher="entry.py"):
        return qa_policy.gate_main(self.policy, [str(q / "qa_preflight_gate.py"), GIT, str(evidence), "--", launcher])

    def test_r03a_unapproved_launcher(self):
        (self.q / "other.py").write_bytes(self.entry)
        for name in ("other.py", "child.py"):
            with self.subTest(name=name):
                self.assertEqual(qa_policy.authorize(self.policy, self.q, name, self.git)[1]["reason"],
                                 "launcher_not_approved")

    def test_r03b_launcher_digest_mismatch(self):
        (self.q / "entry.py").write_bytes(self.entry + b"# changed\n")
        self.assertEqual(qa_policy.authorize(self.policy, self.q, "entry.py", self.git)[1]["reason"],
                         "launcher_digest_mismatch:entry.py")
        self.assertEqual(self.gate(self.q, self.tmp / "Evidence" / "run" / "b.json"), qa_policy.REFUSED)
        self.assertFalse((self.q / "entry-ran.txt").exists())

    def test_r03c_caller_cannot_remove_policy_protection(self):
        q = self.layout(self.tmp / "NSA-QA-Protected")
        allowed, decision = qa_policy.authorize(self.policy, q, "entry.py", self.git, extra_protected=())
        self.assertEqual((allowed, decision["reason"]), (False, "protected_location"))
        outside = self.layout(self.tmp / "Not-A-QA-Name")
        self.assertEqual(qa_policy.authorize(self.policy, outside, "entry.py", self.git)[1]["reason"],
                         "qa_location_outside_policy")

    def test_r03d_evidence_destination_bounds(self):
        root = self.tmp / "Evidence"
        link = root / "link"
        _winapi.CreateJunction(str(self.tmp), str(link))
        try:
            for bad in (self.tmp / "escaped.json", root / "run" / ".." / ".." / "escaped.json",
                        link / "escaped.json", root / "missing" / "x.json", root / "run" / "bad name.json",
                        root / "run" / "x.txt"):
                with self.subTest(bad=str(bad)), self.assertRaises(ValueError):
                    qa_policy.evidence_target(self.policy, bad)
            self.assertEqual(self.gate(self.q, self.tmp / "escaped.json"), qa_policy.REFUSED)
            self.assertFalse((self.tmp / "escaped.json").exists())
            self.assertFalse((self.q / "entry-ran.txt").exists())
        finally:
            os.rmdir(link)

    def test_r03e_existing_evidence_not_overwritten(self):
        existing = self.tmp / "Evidence" / "run" / "existing.json"
        existing.write_text("ORIGINAL", encoding="utf-8")
        with self.assertRaises(ValueError):
            qa_policy.evidence_target(self.policy, existing)
        with self.assertRaises(FileExistsError):
            qa_policy.write_evidence(existing, {"x": 1})
        self.assertEqual(self.gate(self.q, existing), qa_policy.REFUSED)
        self.assertEqual(existing.read_text(encoding="utf-8"), "ORIGINAL")

    def test_r03f_unsafe_workspace_creates_nothing(self):
        top = self.tmp / "NSA-QA-Unsafe"
        (top / ".git").mkdir(parents=True)
        q = self.layout(top)
        evidence = self.tmp / "Evidence" / "run" / "f.json"
        spy = self.spy()
        self.assertEqual(self.gate(q, evidence), qa_policy.REFUSED)
        self.assertEqual(git_calls(spy), [])
        self.assertFalse((q / "runtime").exists())
        self.assertFalse((q / "entry-ran.txt").exists())
        record = json.loads(evidence.read_text(encoding="utf-8"))
        self.assertEqual((record["allowed"], record["reason"]), (False, "outer_repository_marker"))

    def test_r03g_normal_authorized_qa_runs(self):
        evidence = self.tmp / "Evidence" / "run" / "g.json"
        self.assertEqual(self.gate(self.q, evidence), 0)
        self.assertEqual((self.q / "entry-ran.txt").read_text(), qa_policy.GATE_TOKEN)
        self.assertTrue((self.q / "runtime").is_dir() and (self.q / "evidence").is_dir())
        self.assertTrue(json.loads(evidence.read_text(encoding="utf-8"))["allowed"])

    def test_r03i_launcher_arguments_fixed_by_policy(self):
        (self.q / "noop.py").write_text("print('unapproved probe target')\n", encoding="utf-8")
        evidence = self.tmp / "Evidence" / "run" / "i.json"
        self.assertEqual(qa_policy.gate_main(self.policy, [str(self.q / "qa_preflight_gate.py"), GIT, str(evidence),
                                                           "--", "entry.py", "noop"]), qa_policy.REFUSED)
        self.assertEqual(json.loads(evidence.read_text(encoding="utf-8"))["reason"], "launcher_arguments_not_approved")
        self.assertFalse((self.q / "entry-ran.txt").exists())
        approved = qa_policy.APPROVED
        for args, expected in ((("probes", GIT), True), (("noop", GIT), False), (("probes",), False),
                               (("probes", GIT, "extra"), False), (("probes", r"C:\elsewhere\git.exe"), False)):
            with self.subTest(args=args):
                self.assertEqual(qa_policy._same_arguments(approved, "launch_probe.py", args, Path(GIT)), expected)

    def test_r03h_formal_launchers_refuse_direct_start_and_match_policy(self):
        formal = next(p for p in (ROOT / "independent_qa" / "formal", ROOT.parent / "formal",
                                  ROOT) if (p / "launch_probe.py").exists() and (p / "run_batches.py").exists())
        for name, digest in qa_policy.APPROVED.launchers.items():
            with self.subTest(name=name):
                self.assertEqual(hashlib.sha256((formal / name).read_bytes()).hexdigest(), digest)
        for name in sorted(qa_policy.APPROVED.entry):
            with wp01.trusted_tool("python", sys.executable) as python:
                raw = subprocess.run([str(python), "-I", "-B", str(formal / name), "probes", GIT],
                                     capture_output=True, cwd=self.tmp, timeout=30)
            with self.subTest(name=name):
                self.assertNotEqual(raw.returncode, 0)
                self.assertIn(b"QA launch refused", raw.stderr)


class FakeJob:
    def __init__(self, values):
        self.values, self.calls = list(values), 0

    def counts(self):
        self.calls += 1
        value = self.values[min(self.calls, len(self.values)) - 1]
        if isinstance(value, Exception):
            raise value
        return {"active": value, "total": 1}


class IQA04JobSettle(Fixture):
    def start(self, job, code):
        # Working directory outside the temporary fixture so teardown never races a terminating process.
        with wp01.trusted_tool("python", sys.executable) as python:
            return job.start(python, ("-c", code), ROOT / "runtime")

    def test_r04a_transient_delay_settles_to_zero(self):
        job = FakeJob([1, 1, 1, 0])
        self.assertEqual(execution_job.settled_active(job, 2.0), 0)
        self.assertEqual(job.calls, 4)

    def test_r04b_persistent_count_is_reported_after_bounded_wait(self):
        start = time.monotonic()
        self.assertEqual(execution_job.settled_active(FakeJob([1]), 0.3), 1)
        self.assertTrue(0.3 <= time.monotonic() - start < 1.5)
        self.assertEqual(qa_runner.assess(GOOD_TRANSCRIPT, 0, 1), "review")

    def test_r04c_query_failure_is_unconfirmed(self):
        self.assertIsNone(execution_job.settled_active(FakeJob([OSError("fixture query fault")]), 1.0))
        self.assertIsNone(execution_job.settled_active(FakeJob([None]), 1.0))
        self.assertEqual(qa_runner.assess(GOOD_TRANSCRIPT, 0, None), "review")

    def test_r04d_real_exit_zero_and_four(self):
        for code in (0, 4):
            with self.subTest(code=code), execution_job.Job() as job:
                handle = self.start(job, f"raise SystemExit({code})")
                self.assertEqual(execution_job.wait_exit(handle, 10), code)
                self.assertEqual(execution_job.settled_active(job), 0)
        self.assertEqual(qa_runner.assess(GOOD_TRANSCRIPT, 0, 0), "passed")
        self.assertEqual(qa_runner.assess(GOOD_TRANSCRIPT, 4, 0, "test"), "passed")

    def test_r04e_real_residual_descendant_is_not_success(self):
        code = ("import subprocess,sys;"
                "subprocess.Popen([sys.executable,'-I','-c','import time;time.sleep(6)']);"
                "raise SystemExit(0)")
        with execution_job.Job() as job:
            handle = self.start(job, code)
            self.assertEqual(execution_job.wait_exit(handle, 10), 0)
            active = execution_job.settled_active(job, 1.0)
            self.assertGreaterEqual(active, 1)
            self.assertEqual(qa_runner.assess(GOOD_TRANSCRIPT, 0, active), "review")
            self.assertEqual(job.stop(5)["active"], 0)

    def test_r04f_hard_timeout_and_stop_unchanged(self):
        with execution_job.Job() as job:
            handle = self.start(job, "import time;time.sleep(30)")
            with self.assertRaises(TimeoutError):
                execution_job.wait_exit(handle, 0.5)
            self.assertEqual(job.stop(5)["active"], 0)
            # Bounded wait: the handle may signal slightly after the Job count reaches 0.
            self.assertEqual(execution_job.wait_exit(handle, 5), 90)


if __name__ == "__main__":
    unittest.main(verbosity=2)
