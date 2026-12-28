"""WP02-R05 / NSA-IQA-07: isolation evidence library. Low-load; never runs Git or creates repositories.
Run: <APPROVED_PYTHON> -I -B tests/test_wp02r05_isolation.py <APPROVED_GIT>
"""
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).absolute().parents[1]
sys.path.insert(0, str(ROOT / "src"))
import qa_isolation as I  # noqa: E402


def table(*rows):
    return {pid: {"ppid": ppid, "exe": exe, "created": created} for pid, ppid, exe, created in rows}


def base_evidence(**over):
    e = {"contamination_events": [], "not_verified": [], "sampling": {"samples": 5}}
    e.update(over)
    return e


class Isolation(unittest.TestCase):
    def test_i01_descendant_and_external(self):
        t = table((1, 0, "explorer.exe", 1), (10, 1, "python.exe", 10), (11, 10, "python.exe", 11),
                  (12, 11, "git.exe", 12), (20, 1, "Code.exe", 5), (21, 20, "git.exe", 21))
        self.assertTrue(I.is_descendant(t, 12, 10))
        self.assertFalse(I.is_descendant(t, 21, 10))
        self.assertEqual([c["exe"] for c in I.chain(t, 21)], ["git.exe", "Code.exe", "explorer.exe"])

    def test_i02_reused_parent_pid_stops_ancestry(self):
        t = table((30, 0, "System", 1), (40, 99, "python.exe", 500), (50, 40, "git.exe", 100))  # parent newer than child
        links = I.chain(t, 50)
        self.assertEqual(links[-1].get("note"), "parent pid reused")
        self.assertFalse(I.is_descendant(t, 50, 40))

    def test_i03_loops_terminate(self):
        t = table((60, 61, "a.exe", None), (61, 60, "b.exe", None))
        self.assertEqual(len(I.chain(t, 60)), 2)

    def test_i04_workspace_coverage(self):
        self.assertTrue(I.covers(r"C:\NSA-Work", r"C:\NSA-Work\NSA-QA-X\NSA-MVP"))
        self.assertTrue(I.covers(r"c:\nsa-work", r"C:\NSA-Work"))
        self.assertFalse(I.covers(r"C:\NSA-Work\NSA-Development-V1.1", r"C:\NSA-Work\NSA-QA-X"))
        self.assertFalse(I.covers(r"C:\NSA-Wor", r"C:\NSA-Work\NSA-QA-X"))

    def test_i05_workspace_storage_parsing(self):
        with tempfile.TemporaryDirectory(dir=ROOT / "runtime") as tmp:
            s = Path(tmp)
            (s / "a").mkdir(); (s / "a" / "workspace.json").write_text(json.dumps({"folder": "file:///c%3A/NSA-Work"}), encoding="utf-8")
            (s / "b").mkdir(); (s / "b" / "workspace.json").write_text(json.dumps({"workspace": "file:///x.code-workspace"}), encoding="utf-8")
            (s / "c").mkdir(); (s / "c" / "workspace.json").write_text("{broken", encoding="utf-8")
            entries, problems = I.ide_workspaces(s)
            self.assertEqual([e["folder"] for e in entries], ["c:/NSA-Work"])
            self.assertEqual(len(problems), 2)
            self.assertTrue(I.covers(entries[0]["folder"], r"C:\NSA-Work\NSA-QA-WP02-R05"))
            self.assertTrue(I.ide_workspaces(s / "missing")[1])

    def test_i06_verdict_rules(self):
        self.assertEqual(I.verdict(base_evidence()), "CLEAN")
        self.assertEqual(I.verdict(base_evidence(not_verified=["post snapshot failed"])), "NOT_VERIFIED")
        self.assertEqual(I.verdict(base_evidence(sampling={"samples": 0})), "NOT_VERIFIED")  # sampling failure is never CLEAN
        self.assertEqual(I.verdict(base_evidence(contamination_events=[{"kind": "external_git_process"}],
                                                 not_verified=["x"])), "CONTAMINATED")

    def test_i07_fixture_inventory_reads_no_contents(self):
        with tempfile.TemporaryDirectory(dir=ROOT / "runtime") as tmp:
            repo = Path(tmp) / "fixture" / ".git"
            (repo / "objects").mkdir(parents=True)
            (repo / "config").write_bytes(b"[core]\n")  # exact 7 bytes (write_text would add CR on Windows)
            (repo / "objects" / "x").write_bytes(b"12345")
            with patch.object(Path, "read_text", side_effect=AssertionError("contents must not be read")), \
                 patch.object(Path, "read_bytes", side_effect=AssertionError("contents must not be read")):
                found = I.fixture_inventory(tmp)
            self.assertEqual([(Path(f["path"]).parent.name, f["files"], f["bytes"], f["reparse_points"]) for f in found],
                             [("fixture", 2, 12, 0)])

    def test_i08_live_observe_smoke(self):
        with tempfile.TemporaryDirectory(dir=ROOT / "runtime") as tmp:
            storage = Path(tmp) / "storage"; storage.mkdir()
            evidence, code = I.observe([sys.executable, "-I", "-c", "import time; time.sleep(0.3)"], tmp, 0.05, storage)
        self.assertEqual(code, 0)
        self.assertGreater(evidence["sampling"]["samples"], 1)
        self.assertEqual(evidence["schema"], I.SCHEMA)
        self.assertIn(evidence["verdict"], ("CLEAN", "CONTAMINATED"))  # external git from an IDE may legitimately appear
        self.assertTrue(all(e["kind"] == "external_git_process" for e in evidence["contamination_events"]))
        self.assertEqual(evidence["verdict"] == "CLEAN", not evidence["contamination_events"])
        self.assertTrue(evidence["limitations"])

    def test_i09_no_command_line_or_environment_fields(self):
        source = (ROOT / "src" / "qa_isolation.py").read_text(encoding="utf-8")
        for forbidden in ("CommandLine", "PEB", "ReadProcessMemory", "TerminateProcess", "os.environ.copy", "shell=True"):
            self.assertNotIn(forbidden, source)


if __name__ == "__main__":
    sys.argv[1:] = []
    raise SystemExit(0 if unittest.main(verbosity=2, exit=False).result.wasSuccessful() else 1)
