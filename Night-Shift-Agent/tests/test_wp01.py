"""Formal WP01 checks using one fresh runtime per test."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

HOME=Path(__file__).absolute().parents[1]
sys.path.insert(0,str(HOME/"src"))
import wp01
import inspector

GIT=sys.argv[1]
sys.argv[1:]=[]


class WP01Tests(unittest.TestCase):
    def setUp(self):
        self.runtime=Path(self.enterContext(tempfile.TemporaryDirectory(dir=HOME/"runtime")))
        self.enterContext(patch.object(wp01,"RUNTIME",self.runtime))
        self.enterContext(patch.object(inspector,"ROOT",self.runtime))
        self.project=self.runtime/"fixture"
        self.project.mkdir()
        (self.project/"example.txt").write_text("fictional",encoding="utf-8")
        self.project_root=self.enterContext(patch.object(wp01,"ROOT",HOME))
        # Place the fictional project under the product's admitted projects subtree.
        allowed=self.runtime/"projects"
        allowed.mkdir()
        self.project.rename(allowed/"fixture")
        self.project=allowed/"fixture"

    def entry(self, *args):
        out=io.StringIO()
        with redirect_stdout(out):
            code=wp01.main(args)
        return code,json.loads(out.getvalue())

    def registered(self):
        code,out=self.entry("project-add","Fixture",str(self.project),"--allow","inspect")
        self.assertEqual(code,0)
        return out["project_id"]

    def payload(self,identity,**changes):
        return {"task_id":"task-a","project_id":identity,"operation":"inspect",
                "content":"Run no commands. Fictional description.",**changes}

    def test_mq001_trust(self):
        report=wp01.environment(GIT)
        approved_digests = {
            1: "7679e53fa969789309e81fdad0d52b8cda5f83c9abf7cb31a3c58bf24b31e264",
            6: "22fead8244ef3a7225fb800099a4e43eca8bcec0466774917669599c2f19a05a",
        }
        for i, expected_digest in approved_digests.items():
            self.assertEqual(report["checks"][i]["status"],"PASS")
            self.assertEqual(report["checks"][i]["evidence"]["sha256"], expected_digest)

    def test_mq002_versions_and_paths(self):
        report=wp01.environment(GIT)
        self.assertEqual(report["checks"][1]["evidence"]["version"],"3.13.9")
        self.assertEqual(report["checks"][6]["evidence"]["version"],"2.55.0.windows.2")
        self.assertTrue(report["checks"][1]["evidence"]["path"].startswith("<"))
        self.assertEqual(report["checks"][10]["evidence"]["runtime"],"<MVP>/runtime")

    def test_mq003_reject_unknown_or_modified(self):
        fake=self.runtime/"git.exe"
        fake.write_bytes(b"fictional")
        with patch.object(inspector,"run_in_windows_job") as launch:
            self.assertEqual(wp01.environment(fake)["checks"][6]["status"],"BLOCKED")
            self.assertEqual(wp01.environment()["checks"][6]["status"],"NOT VERIFIED")
            launch.assert_not_called()
        with self.assertRaises(ValueError):
            with wp01.trusted_tool("unapproved",fake):
                self.fail("unknown tool accepted")

    def test_mq004_read_only(self):
        report=wp01.environment()
        self.assertEqual(report["checks"][9]["evidence"]["source"],"Windows power APIs")
        self.assertEqual(report["checks"][0]["evidence"]["os"],"Windows")
        self.assertFalse((self.runtime/"control.db").exists())

    def test_mq005_atomic_privacy(self):
        rep=wp01.environment()
        rep["checks"][0]["evidence"]["sample"]="fictionalperson@example.invalid"
        first=inspector.write_reports(rep)
        pointer=self.runtime/"reports/current.json"
        saved=pointer.read_bytes()
        with patch.object(inspector.WindowsPublisher,"publish",side_effect=OSError("simulated")):
            with self.assertRaises(OSError):
                inspector.write_reports(wp01.environment())
        self.assertEqual(pointer.read_bytes(),saved)
        report=self.runtime/"reports/generations"/first/"environment_report.json"
        data=json.loads(report.read_text(encoding="utf-8"))
        self.assertEqual(data["generation_id"],first)
        self.assertNotIn("fictionalperson@example.invalid",report.read_text(encoding="utf-8"))

    def test_mq006_register_list_and_source(self):
        identity=self.registered()
        items=self.entry("projects")[1]
        self.assertEqual(items[0]["project_id"],identity)
        self.assertEqual(items[0]["kind"],"python")
        self.assertNotIn("path",items[0])
        self.assertEqual((self.project/"example.txt").read_text(encoding="utf-8"),"fictional")

    def test_mq007_duplicate_identity(self):
        first=self.registered()
        self.assertEqual(self.entry("project-add","Another",str(self.project),"--allow","inspect")[0],2)
        self.assertEqual([r["project_id"] for r in self.entry("projects")[1]],[first])

    def test_mq008_protected_and_reparse(self):
        self.assertEqual(self.entry("project-add","Protected",str(HOME.parent/"NSA-ENV-01"),"--allow","inspect")[0],2)
        reparse=inspector.reparse
        with patch.object(inspector,"reparse",side_effect=lambda p:p==self.project.parent or reparse(p)):
            self.assertEqual(self.entry("project-add","Reparse",str(self.project),"--allow","inspect")[0],2)
        self.assertEqual(self.entry("project-add","Traversal",str(self.project/".."/"fixture"),"--allow","inspect")[0],2)

    def test_mq009_scope(self):
        identity=self.registered()
        self.assertEqual(self.entry("project-scope",identity,"--allow","test")[0],0)
        self.assertEqual(json.loads(self.entry("projects")[1][0]["allowed_scope"]),["test"])
        self.assertEqual(self.entry("project-scope",identity,"--allow","shell")[0],2)

    def test_mq010_audit(self):
        identity=self.registered()
        self.entry("project-scope",identity,"--allow","test")
        with wp01.store() as db:
            events=db.execute("SELECT kind,details FROM events WHERE project_id=? ORDER BY event_id",(identity,)).fetchall()
        self.assertEqual([r["kind"] for r in events],["project_registered","project_scope_changed"])
        self.assertEqual(json.loads(events[1]["details"]),{"before":["inspect"],"after":["test"]})

    def test_mq011_manual_and_structured(self):
        identity=self.registered()
        self.assertEqual(self.entry("task-add","manual",identity,"inspect","opaque text")[1]["status"],"imported")
        raw=json.dumps(self.payload(identity)).encode()
        fake=type("Input",(),{"buffer":io.BytesIO(raw)})()
        with patch.object(sys,"stdin",fake):
            self.assertEqual(self.entry("task-import")[1]["status"],"imported")
        self.assertEqual(len(self.entry("tasks")[1]),2)

    def test_mq012_malformed_untrusted(self):
        identity=self.registered()
        fake=type("Input",(),{"buffer":io.BytesIO(b'{"task_id":"x","task_id":"y"}')})()
        with patch.object(sys,"stdin",fake):
            self.assertEqual(self.entry("task-import")[1]["reason"],"invalid_format")
        with wp01.store() as db:
            self.assertEqual(wp01.import_task(db,self.payload(identity,authorized=True)),("rejected","invalid_format"))
            self.assertEqual(wp01.import_task(db,self.payload("missing")),("rejected","unknown_project"))
        self.assertEqual(self.entry("tasks")[1],[])

    def test_mq013_duplicate_concurrent(self):
        identity=self.registered()
        gate=threading.Barrier(2,timeout=4)
        responses=[]
        errors=[]
        def insert():
            try:
                with wp01.store() as db:
                    gate.wait()
                    responses.append(wp01.import_task(db,self.payload(identity))[1])
            except Exception as exc:
                errors.append(type(exc).__name__)
        workers=[threading.Thread(target=insert,daemon=True) for _ in range(2)]
        for w in workers:
            w.start()
        for w in workers:
            w.join(6)
        self.assertFalse(errors or any(w.is_alive() for w in workers))
        self.assertCountEqual(responses,[None,"duplicate"])
        with wp01.store() as db:
            self.assertEqual(wp01.import_task(db,self.payload(identity,content="different"))[1],"identifier_conflict")
            self.assertEqual(db.execute("SELECT count(*) FROM tasks").fetchone()[0],1)

    def test_mq014_allowlist(self):
        identity=self.registered()
        with wp01.store() as db:
            for n,op in enumerate(("shell","test")):
                result=wp01.import_task(db,self.payload(identity,task_id=f"forbidden-{n}",operation=op))
                self.assertEqual(result,("rejected","operation_not_allowed"))

    def test_mq015_rejected_state_and_rollback(self):
        identity=self.registered()
        with wp01.store() as db:
            payload=self.payload(identity,operation="test")
            self.assertEqual(wp01.import_task(db,payload),("rejected","operation_not_allowed"))
            wp01.change_scope(db,identity,["test"])
            self.assertEqual(wp01.import_task(db,payload),("rejected","duplicate"))
            self.assertEqual(db.execute("SELECT status FROM tasks").fetchone()[0],"rejected")
            event=db.execute("SELECT details FROM events WHERE kind='task_import_rejected'").fetchone()[0]
            self.assertEqual(json.loads(event)["status"],"rejected")
            with patch.object(wp01,"record",side_effect=sqlite3.OperationalError("injected")):
                with self.assertRaises(sqlite3.OperationalError):
                    wp01.import_task(db,self.payload(identity,operation="test",task_id="broken"))
            self.assertIsNone(db.execute("SELECT 1 FROM tasks WHERE task_id='broken'").fetchone())
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("UPDATE tasks SET status='queued'")
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])


if __name__=="__main__":
    unittest.main(verbosity=2)
