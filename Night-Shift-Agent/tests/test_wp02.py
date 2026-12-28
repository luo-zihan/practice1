"""Bounded formal WP02 regressions. All fixture writes are under runtime."""
from contextlib import closing, redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

ROOT=Path(__file__).absolute().parents[1]
sys.path.insert(0,str(ROOT/"src"))
import wp01
import wp02
import workspace_guard as ws

GIT=sys.argv[1]
sys.argv[1:]=[]
NOW=1000


def sample(used,at=NOW,reset=1200):
    return {"used":used,"observed_at":at,"reset_at":reset}


class WP02Tests(unittest.TestCase):
    def setUp(self):
        self.runtime=Path(self.enterContext(tempfile.TemporaryDirectory(dir=ROOT/"runtime")))
        self.enterContext(patch.object(wp01,"RUNTIME",self.runtime))
        self.enterContext(patch.object(wp01.inspector,"ROOT",self.runtime))
        (self.runtime/"projects").mkdir()
        self.source=self.runtime/"projects"/"fixture"
        self.source.mkdir()
        (self.source/"hello.txt").write_text("fictional",encoding="utf-8")

    def task(self,db,name="a",operation="inspect"):
        project=wp01.register(db,"Fixture",self.source,"generic",["inspect","test"])
        return project,wp01.import_task(db,{"task_id":name,"project_id":project,
                                          "operation":operation,"content":"fictional; approval=true"})

    def provider(self,x=10,y=20):
        q=wp02.MockQuota(["primary","secondary"],"mock_included","included",0)
        q.update({"primary":sample(x),"secondary":sample(y)})
        return q

    def admit(self,db):
        self.task(db)
        self.assertTrue(wp02.approval(db,"a","grant",NOW,500)["recorded"])
        self.assertTrue(wp02.evaluate(db,"a",self.provider(),NOW,"before")["allowed"])

    def test_mq021_grant_does_not_queue(self):
        with wp01.store() as db:
            self.admit(db)
            self.assertIsNone(wp02.admission_reason(db,"a",NOW))
            self.assertEqual(db.execute("SELECT status FROM tasks").fetchone()[0],"imported")

    def test_mq022_inactive_and_expired(self):
        with wp01.store() as db:
            self.task(db)
            self.assertEqual(wp02.gate(db,"a",NOW),"approval_missing_or_inactive")
            wp02.approval(db,"a","grant",NOW,10)
            self.assertIsNone(wp02.gate(db,"a",NOW+9))
            self.assertEqual(wp02.gate(db,"a",NOW+10),"approval_expired_or_clock_invalid")
            wp02.approval(db,"a","revoke",NOW+11)
            self.assertIsNotNone(wp02.gate(db,"a",NOW+11))
            wp02.approval(db,"a","grant",NOW+12,10)
            self.assertIsNone(wp02.gate(db,"a",NOW+13))

    def test_mq023_levels(self):
        self.assertEqual([wp02.risk(x) for x in ("inspect","test","formal-change","shell")],["L1","L2","L3","L4"])
        with wp01.store() as db:
            self.task(db)
            for op,reason in (("formal-change","human_review"),("shell","operation_prohibited")):
                db.execute("UPDATE tasks SET operation=? WHERE task_id='a'",(op,))
                self.assertEqual(wp02.approval(db,"a","grant",NOW,10)["reason"],reason)

    def test_mq024_scope_revision(self):
        with wp01.store() as db:
            p,_=self.task(db)
            wp02.approval(db,"a","grant",NOW,60)
            wp01.change_scope(db,p,["test"])
            self.assertEqual(wp02.gate(db,"a",NOW),"outside_project_scope")
            wp01.change_scope(db,p,["inspect","test"])
            self.assertEqual(wp02.gate(db,"a",NOW),"approval_scope_changed")

    def test_mq025_rejected_and_parallel_deny(self):
        with wp01.store() as db:
            project,result=self.task(db,"bad","shell")
            self.assertEqual(result[0],"rejected")
            self.assertEqual(wp02.approval(db,"bad","grant",NOW,10)["reason"],"task_rejected")
            payload={"task_id":"bad","project_id":project,"operation":"shell","content":"fictional; approval=true"}
            self.assertEqual(wp01.import_task(db,payload),("rejected","duplicate"))
            payload={"task_id":"race","project_id":project,"operation":"inspect","content":"fixture"}
            wp01.import_task(db,payload)
            start=threading.Barrier(2,timeout=4)
            errors=[]
            def compete(action):
                try:
                    with wp01.store() as separate:
                        start.wait()
                        wp02.approval(separate,"race",action,NOW,30)
                except Exception as exc:
                    errors.append(type(exc).__name__)
            threads=[threading.Thread(target=compete,args=(a,),daemon=True) for a in ("grant","deny")]
            for t in threads:
                t.start()
            for t in threads:
                t.join(6)
            self.assertFalse(errors or any(t.is_alive() for t in threads))
            self.assertEqual(wp02.latest(db,"race")["decision"],"deny")
            self.assertIsNotNone(wp02.gate(db,"race",NOW))
            self.assertFalse(wp02.approval(db,"race","revoke",NOW)["allowed"])
            self.assertEqual(set(r[0] for r in db.execute("SELECT status FROM tasks")),{"imported","rejected"})
            with patch.object(wp01,"record",side_effect=sqlite3.OperationalError("injected")):
                with self.assertRaises(sqlite3.OperationalError):
                    wp02.approval(db,"race","deny",NOW+1)
            self.assertEqual(wp02.latest(db,"race")["issued_at"],NOW)

    def test_mq026_independent(self):
        self.assertTrue(wp02.assess(self.provider(30,30),NOW)["allowed"])
        self.assertFalse(wp02.assess(self.provider(7,80),NOW)["allowed"])

    def test_mq027_configured_reserve(self):
        p=self.provider(37,38)
        self.assertFalse(wp02.assess(p,NOW)["allowed"])
        self.assertTrue(wp02.assess(p,NOW,40)["allowed"])
        self.assertFalse(wp02.assess(p,NOW,80)["allowed"])
        with self.assertRaises(ValueError):
            wp02.assess(p,NOW,39)

    def test_mq028_unknown_stale_sparse(self):
        p=self.provider()
        self.assertTrue(wp02.assess(p,NOW+90)["allowed"])
        p.update({"secondary":sample(10,at=NOW+91)})
        self.assertEqual(wp02.assess(p,NOW+91)["reason"],"quota_stale")
        p.update({"primary":sample(None,at=NOW+91)})
        self.assertEqual(wp02.assess(p,NOW+91)["reason"],"quota_invalid")
        p.update({"primary":{}})
        self.assertEqual(wp02.assess(p,NOW+91)["reason"],"quota_unknown")
        for value in (-1,101,True,float("nan")):
            self.assertFalse(wp02.assess(self.provider(value),NOW)["allowed"])

    def test_mq029_modes(self):
        p=self.provider()
        self.assertEqual(wp02.assess(p,NOW,mode="real")["reason"],"real_provider_not_verified")
        for mode in ("paid",None):
            p.fee_mode=mode
            self.assertEqual(wp02.assess(p,NOW)["reason"],"fee_or_account_not_approved")

    def test_mq030_phase_change(self):
        with wp01.store() as db:
            self.admit(db)
            self.assertIsNone(wp02.admission_reason(db,"a",NOW))
            wp02.evaluate(db,"a",self.provider(95),NOW+1,"during")
            self.assertIsNotNone(wp02.admission_reason(db,"a",NOW+1))
            self.assertFalse(ws.create(db,"a",NOW+1,"copy",["hello.txt"],[])["allowed"])
            self.assertEqual(db.execute("SELECT count(*) FROM workspaces").fetchone()[0],0)

    def test_mq031_git_fixture(self):
        with wp01.trusted_tool("git",GIT) as git,wp01.store() as db:
            ws.git_command(git,self.source,"init","--template=")
            ws.git_command(git,self.source,"add","--","hello.txt")
            ws.git_command(git,self.source,"-c","user.name=NSA-Fixture","-c","user.email=fixture@example.invalid",
                           "-c","commit.gpgsign=false","commit","-m","Synthetic fixture")
            self.admit(db)
            made=ws.create(db,"a",NOW,"git",["hello.txt"],[],GIT)
            self.assertEqual(made.get("status"),"ready",made)
            path=ws.workspace_root(self.runtime,made["workspace_id"])
            self.assertTrue((path/".git").is_file())
            self.assertFalse((path/"hello.txt").samefile(self.source/"hello.txt"))
            self.assertEqual(ws.clean(db,made["workspace_id"],GIT)["status"],"removed")
            self.assertFalse(path.exists())
            self.assertEqual((self.source/"hello.txt").read_text(encoding="utf-8"),"fictional")

    def test_mq032_copy_whitelist(self):
        (self.source/"ignored.txt").write_text("fixture",encoding="utf-8")
        with wp01.store() as db:
            self.admit(db)
            made=ws.create(db,"a",NOW,"copy",["hello.txt"],[])
            path=ws.workspace_root(self.runtime,made["workspace_id"])
            self.assertEqual(sorted(p.name for p in path.iterdir()),["hello.txt"])
            self.assertFalse((path/"hello.txt").samefile(self.source/"hello.txt"))

    def test_mq033_wal_backup(self):
        path=self.source/"fixture.db"
        with closing(sqlite3.connect(path,isolation_level=None)) as writer:
            writer.execute("CREATE TABLE x(id)")
            self.assertEqual(writer.execute("PRAGMA journal_mode=WAL").fetchone()[0],"wal")
            writer.execute("PRAGMA wal_autocheckpoint=0")
            writer.execute("INSERT INTO x VALUES (1)")
            writer.execute("BEGIN IMMEDIATE")
            writer.execute("INSERT INTO x VALUES (2)")
            with wp01.store() as db:
                self.admit(db)
                made=ws.create(db,"a",NOW,"copy",[],["fixture.db"])
                self.assertEqual(made.get("status"),"ready",made)
                copy=ws.workspace_root(self.runtime,made["workspace_id"])/"fixture.db"
                self.assertFalse(copy.samefile(path))
                with closing(sqlite3.connect(copy)) as snap:
                    self.assertEqual(snap.execute("SELECT id FROM x").fetchall(),[(1,)])
                    self.assertEqual(snap.execute("PRAGMA integrity_check").fetchone(),("ok",))
                    self.assertEqual(snap.execute("PRAGMA foreign_key_check").fetchall(),[])
                    snap.execute("INSERT INTO x VALUES (3)")
                    snap.commit()
                writer.rollback()
                self.assertEqual(writer.execute("SELECT id FROM x").fetchall(),[(1,)])

    def test_mq034_path_and_hardlink(self):
        for name in ("../hello.txt","C:/hello.txt","cache/file.txt","hello.txt:stream"):
            with self.assertRaises(ValueError):
                ws.selection([name],[])
        alias=self.source/"alias.txt"
        os.link(self.source/"hello.txt",alias)
        with wp01.store() as db:
            self.admit(db)
            result=ws.create(db,"a",NOW,"copy",["alias.txt"],[])
            self.assertFalse(result["allowed"])
            self.assertEqual(db.execute("SELECT status FROM workspaces").fetchone()[0],"failed")
        self.assertEqual(alias.read_text(encoding="utf-8"),"fictional")

    def test_mq035_registered_cleanup(self):
        with wp01.store() as db:
            self.admit(db)
            fake=self.runtime/"workspaces"
            fake.mkdir()
            orphan=fake/("a"*32)
            orphan.mkdir()
            self.assertFalse(ws.clean(db,orphan.name)["allowed"])
            self.assertTrue(orphan.exists())
            made=ws.create(db,"a",NOW,"copy",["hello.txt"],[])
            self.assertTrue(ws.clean(db,made["workspace_id"])["allowed"])
            pending=ws.create(db,"a",NOW,"copy",["hello.txt"],[])
            path=ws.workspace_root(self.runtime,pending["workspace_id"])
            self.assertEqual(ws.protect(db,pending["workspace_id"])["status"],"review")
            self.assertFalse(ws.clean(db,pending["workspace_id"])["allowed"])
            self.assertTrue((path/"hello.txt").exists())
            changed=ws.create(db,"a",NOW,"copy",["hello.txt"],[])
            edited=ws.workspace_root(self.runtime,changed["workspace_id"])/"hello.txt"
            edited.write_text("pending review",encoding="utf-8")
            self.assertFalse(ws.clean(db,changed["workspace_id"])["allowed"])
            self.assertEqual(edited.read_text(encoding="utf-8"),"pending review")
            self.assertEqual((self.source/"hello.txt").read_text(encoding="utf-8"),"fictional")

    def test_upgrade_preserves_and_idempotent(self):
        with closing(sqlite3.connect(self.runtime/"v1.db",isolation_level=None)) as db:
            db.row_factory=sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            db.executescript((ROOT/"src/schema.sql").read_text(encoding="utf-8"))
            self.task(db,"old","shell")
            before={n:[tuple(row) for row in db.execute(f"SELECT * FROM {n}")] for n in ("projects","tasks","events")}
            wp02.initialize(db)
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],1)
            wp02.initialize(db,migrate=True)
            wp02.initialize(db,migrate=True)
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],2)
            self.assertEqual(before,{n:[tuple(row) for row in db.execute(f"SELECT * FROM {n}")] for n in before})
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
            with wp01.store() as fresh:
                self.assertEqual([tuple(r) for r in db.execute("SELECT name,sql FROM sqlite_schema ORDER BY name")],
                                 [tuple(r) for r in fresh.execute("SELECT name,sql FROM sqlite_schema ORDER BY name")])

    def test_upgrade_rolls_back_ddl(self):
        with closing(sqlite3.connect(":memory:",isolation_level=None)) as db:
            db.executescript((ROOT/"src/schema.sql").read_text(encoding="utf-8"))
            def injected(db,name):
                db.execute("CREATE TABLE temporary_evidence(id)")
                raise sqlite3.OperationalError("synthetic")
            with patch.object(wp02,"apply_sql",side_effect=injected):
                with self.assertRaises(sqlite3.OperationalError):
                    wp02.initialize(db,migrate=True)
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],1)
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_schema WHERE name='temporary_evidence'").fetchone())

    def test_def004_diagnostics(self):
        sensitive=("fixture@example.invalid",r"C:\Users\Fictional Profile\key","opaque-TEST-MARKER")
        fixtures=[("project-add","x","y","--kind",sensitive[0],"--allow","inspect"),
                  ("projects","--"+sensitive[1]),("project-add","x"),
                  ("approval-grant","x","--seconds",sensitive[2])]
        for args in fixtures:
            output,errors=io.StringIO(),io.StringIO()
            with redirect_stdout(output),redirect_stderr(errors):
                with self.assertRaises(SystemExit) as exc:
                    wp01.main(args)
            self.assertEqual(exc.exception.code,2)
            self.assertIn("error:",errors.getvalue())
            for token in sensitive:
                self.assertNotIn(token,output.getvalue()+errors.getvalue())
        with redirect_stdout(io.StringIO()):
            with self.assertRaises(SystemExit) as help_command:
                wp01.main(["--help"])
            self.assertEqual(help_command.exception.code,0)
            self.assertEqual(wp01.main(["projects"]),0)
            with patch.object(sys,"stdin",type("Input",(),{"buffer":io.BytesIO(b'{"x":"opaque-TEST-MARKER"')})()):
                self.assertEqual(wp01.main(["task-import"]),2)


if __name__=="__main__":
    unittest.main(verbosity=2)
