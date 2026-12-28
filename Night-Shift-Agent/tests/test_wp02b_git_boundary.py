"""NSA-DAY3-WP02-B negative tests for G3B-DEF-01/02/03.

Every fixture is synthetic and lives in a temporary directory under runtime.
No real home directory, user repository or sensitive file is used.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02b_git_boundary.py <APPROVED_GIT>
"""
import _winapi
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import git_boundary
import inspector
import wp01
import wp02
import workspace_guard as ws

GIT = sys.argv[1]
sys.argv[1:] = []
NOW = 1000
IDENTITY = ("-c", "user.name=NSA-Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false")


def snapshot(repo):
    """Byte-level fingerprint of a repository administrative directory."""
    admin = Path(repo) / ".git"
    result = {}
    for directory, _, names in os.walk(admin):
        for name in names:
            path = Path(directory) / name
            result[path.relative_to(admin).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


class GitBoundaryTests(unittest.TestCase):
    def setUp(self):
        (ROOT / "runtime").mkdir(exist_ok=True)
        self.runtime = Path(self.enterContext(tempfile.TemporaryDirectory(dir=ROOT / "runtime")))
        self.enterContext(patch.object(wp01, "RUNTIME", self.runtime))
        self.enterContext(patch.object(wp01.inspector, "ROOT", self.runtime))
        self.git = self.enterContext(wp01.trusted_tool("git", GIT))
        (self.runtime / "projects").mkdir()
        self.source = self.runtime / "projects" / "fixture"
        self.source.mkdir()
        (self.source / "hello.txt").write_text("fictional", encoding="utf-8")

    def make_repo(self, path, name="hello.txt"):
        path.mkdir(parents=True, exist_ok=True)
        if not (path / name).exists():
            (path / name).write_text("fictional", encoding="utf-8")
        git_boundary.command(self.git, path, "init", "--template=")
        git_boundary.command(self.git, path, "add", "--", name)
        git_boundary.command(self.git, path, *IDENTITY, "commit", "-m", "Synthetic fixture")
        return path

    def outer_with_inner(self):
        outer = self.make_repo(self.runtime / "outer")
        inner = outer / "inner"
        inner.mkdir()
        (inner / "x.txt").write_text("fictional", encoding="utf-8")
        return outer, inner

    def admit(self, db):
        project = wp01.register(db, "Fixture", self.source, "generic", ["inspect", "test"])
        wp01.import_task(db, {"task_id": "a", "project_id": project, "operation": "inspect",
                              "content": "fictional; approval=true"})
        self.assertTrue(wp02.approval(db, "a", "grant", NOW, 500)["recorded"])
        q = wp02.MockQuota(["primary", "secondary"], "mock_included", "included", 0)
        q.update({k: {"used": 10, "observed_at": NOW, "reset_at": 1200} for k in ("primary", "secondary")})
        self.assertTrue(wp02.evaluate(db, "a", q, NOW, "before")["allowed"])

    def create(self, db, kind):
        return ws.create(db, "a", NOW, kind, ["hello.txt"], [], GIT if kind == "git" else None,
                         clock=lambda: NOW)

    # 1. A non-Git workspace never reaches upward into another repository.
    def test_n01_non_git_directory_does_not_reach_outer_repository(self):
        outer, inner = self.outer_with_inner()
        # Control: an ancestor repository marker is visible from inner, so the fixture is meaningful.
        # (WP02-R01/NSA-IQA-01 removed the unbounded Git probe this control previously used.)
        self.assertEqual(git_boundary.outer_repositories(inner), [(str(outer / ".git"), "marker_present")])
        before = snapshot(outer)
        for args in (("add", "--", "x.txt"), ("rev-parse", "--show-toplevel"), ("status", "--porcelain"),
                     (*IDENTITY, "commit", "--allow-empty", "-m", "must not land")):
            with self.subTest(args=args), self.assertRaises(ValueError):
                ws.git_command(self.git, inner, *args)
        with self.assertRaises(git_boundary.BoundaryError):
            git_boundary.verify_repository(self.git, inner)
        self.assertEqual(snapshot(outer), before)

    # 2. A workspace below an upper repository is refused before any change.
    def test_n02_upper_repository_refuses_workspace_before_change(self):
        self.make_repo(self.runtime, name="marker.txt")
        before = snapshot(self.runtime)
        with wp01.store() as db:
            self.admit(db)
            for kind in ("copy", "git"):
                with self.subTest(kind=kind):
                    self.assertEqual(self.create(db, kind), {"allowed": False, "reason": "repository_boundary"})
            self.assertEqual(db.execute("SELECT count(*) FROM workspaces").fetchone()[0], 0)
            refused = db.execute("SELECT details FROM events WHERE kind='workspace_refused'").fetchall()
            self.assertEqual(len(refused), 2)
            self.assertIn('"reason": "outer_repository_marker"', refused[0][0])
        self.assertFalse((self.runtime / "workspaces").exists())
        self.assertEqual(snapshot(self.runtime), before)
        self.assertFalse(git_boundary.preflight(self.source, self.git)["allowed"])

    # 3. Repositories outside the authorized target are refused.
    def test_n03_repository_outside_authorized_target_refused(self):
        other = self.make_repo(self.runtime / "elsewhere")
        before = snapshot(other)
        # Registered directory redirected by a gitfile to another repository.
        (self.source / ".git").write_text(f"gitdir: {other / '.git'}\n", encoding="utf-8")
        with self.assertRaises(git_boundary.BoundaryError) as caught:
            git_boundary.verify_repository(self.git, self.source)
        self.assertEqual(caught.exception.reason, "repository_redirect_rejected")
        with wp01.store() as db:
            self.admit(db)
            self.assertEqual(self.create(db, "git")["reason"], "workspace_safety_check")
        # Subdirectory of a repository is not that repository.
        sub = other / "sub"
        sub.mkdir()
        with self.assertRaises(git_boundary.BoundaryError):
            git_boundary.verify_repository(self.git, sub)
        # A repository outside runtime/projects is never a registered project root.
        with self.assertRaises(ValueError):
            ws.project_root(self.runtime, other)
        self.assertEqual(snapshot(other), before)

    # 4. Inherited environment cannot redirect the Git target.
    def test_n04_inherited_environment_cannot_redirect_target(self):
        outer, inner = self.outer_with_inner()
        before = snapshot(outer)
        hostile = {"GIT_DIR": str(outer / ".git"), "GIT_WORK_TREE": str(outer),
                   "GIT_INDEX_FILE": str(outer / ".git" / "index"), "GIT_CEILING_DIRECTORIES": "",
                   "GIT_DISCOVERY_ACROSS_FILESYSTEM": "1", "GIT_CONFIG_COUNT": "1",
                   "GIT_CONFIG_KEY_0": "core.worktree", "GIT_CONFIG_VALUE_0": str(outer)}
        with patch.dict(os.environ, hostile):
            env = inspector.child_environment(r"C:\Windows\System32", git_boundary.environment(inner))
            for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0"):
                self.assertNotIn(key, env)
            self.assertEqual(env["GIT_CEILING_DIRECTORIES"], str(outer))
            self.assertEqual(env["GIT_DISCOVERY_ACROSS_FILESYSTEM"], "0")
            for args in (("add", "--", "x.txt"), (*IDENTITY, "commit", "--allow-empty", "-m", "must not land")):
                with self.subTest(args=args), self.assertRaises(ValueError):
                    ws.git_command(self.git, inner, *args)
        for override in ({"GIT_DIR": "x"}, {"GIT_WORK_TREE": "x"}, {"GIT_CEILING_DIRECTORIES": ""}, {"PATH": "x"}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                inspector.child_environment(r"C:\Windows\System32", override)
        self.assertEqual(snapshot(outer), before)

    # 5. Path aliases and reparse points are handled safely.
    def test_n05_junction_and_case_alias(self):
        repo = self.make_repo(self.source)
        identity = git_boundary.verify_repository(self.git, repo)
        alias = Path(str(repo).upper())
        self.assertEqual(git_boundary.verify_repository(self.git, alias), identity)
        link = self.runtime / "projects" / "link"
        _winapi.CreateJunction(str(repo), str(link))
        try:
            with self.assertRaises(git_boundary.BoundaryError):
                git_boundary.verify_repository(self.git, link)
            with self.assertRaises(ValueError):
                ws.git_command(self.git, link, "status")
            self.assertEqual(git_boundary.preflight(link / "child")["reason"], "location_unverifiable")
            # A registered directory whose .git is a junction to another repository.
            other = self.make_repo(self.runtime / "other")
            before = snapshot(other)
            redirected = self.runtime / "projects" / "redirected"
            redirected.mkdir()
            _winapi.CreateJunction(str(other / ".git"), str(redirected / ".git"))
            with self.assertRaises(git_boundary.BoundaryError) as caught:
                git_boundary.verify_repository(self.git, redirected)
            self.assertEqual(caught.exception.reason, "repository_path_unsafe")
            os.rmdir(redirected / ".git")
            self.assertEqual(snapshot(other), before)
        finally:
            os.rmdir(link)

    def test_n05b_symbolic_link(self):
        repo = self.make_repo(self.source)
        link = self.runtime / "projects" / "symlink"
        try:
            os.symlink(repo, link, target_is_directory=True)
        except OSError:
            self.skipTest("symbolic link creation requires a privilege this account lacks")
        try:
            with self.assertRaises(git_boundary.BoundaryError):
                git_boundary.verify_repository(self.git, link)
        finally:
            os.rmdir(link)

    # 6. Authorized workspaces still perform the existing allowed operations.
    def test_n06_authorized_workspace_still_works(self):
        self.make_repo(self.source)
        self.assertTrue(git_boundary.preflight(self.source.parent, self.git)["allowed"])
        with wp01.store() as db:
            self.admit(db)
            for kind in ("git", "copy"):
                with self.subTest(kind=kind):
                    made = self.create(db, kind)
                    self.assertEqual(made.get("status"), "ready", made)
                    path = ws.workspace_root(self.runtime, made["workspace_id"])
                    self.assertEqual((path / "hello.txt").read_text(encoding="utf-8"), "fictional")
                    self.assertEqual(ws.clean(db, made["workspace_id"], GIT)["status"], "removed")
                    self.assertFalse(path.exists())

    # 7. Refused operations leave upper and external repositories unchanged,
    #    and the QA preflight refuses violating locations before any change.
    def test_n07_refusals_do_not_modify_and_preflight_reports(self):
        outer, inner = self.outer_with_inner()
        before = snapshot(outer)
        result = git_boundary.preflight(inner / "qa", self.git)
        self.assertFalse(result["allowed"])
        self.assertEqual(result["reason"], "outer_repository_marker")
        self.assertFalse((inner / "qa").exists())
        clean = self.runtime / "clean"
        clean.mkdir()
        self.assertTrue(git_boundary.preflight(clean, self.git)["allowed"])
        self.assertEqual(git_boundary.preflight(clean, self.git, protected=[self.runtime])["reason"],
                         "protected_location")
        self.assertEqual(snapshot(outer), before)
        self.assertNotIn(str(Path.home()).lower(), repr(result).lower())


if __name__ == "__main__":
    unittest.main(verbosity=2)
