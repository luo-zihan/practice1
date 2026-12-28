"""WP03 bounded fictional fixtures and retained safety regressions."""
import _winapi
from contextlib import closing
import io
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import threading
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

ROOT=Path(__file__).absolute().parents[1]
sys.path.insert(0,str(ROOT/"src"))
import wp01
import wp02
import wp03
import workspace_guard as ws
from execution_job import Job, until, wait_exit

RESULTS={}
GIT=sys.argv[1] if len(sys.argv)>1 else None


def child_fixture(action,runtime,run_id):
    wp01.RUNTIME=wp03.approved_runtime(Path(runtime))
    with wp01.store() as db:
        if action=="controller":
            until(lambda: True if wp03.row(db,run_id)["child_started_at"] else None,5)
        else:
            wp03.supervise(db,wp01.RUNTIME,run_id,"long")


class WP03Tests(unittest.TestCase):
    def setUp(self):
        self.runtime=ROOT/"runtime"/("wp03-"+uuid4().hex[:12])
        self.enterContext(patch.object(wp01,"RUNTIME",self.runtime))
        wp03.initialize_runtime(self.runtime)
        self.enterContext(patch.object(wp01.inspector,"ROOT",self.runtime))
        self.db=self.enterContext(wp01.store())
        self.detail=RESULTS.setdefault(self._testMethodName,[])
        self.source=self.runtime/"projects"/"fictional"
        self.source.mkdir()
        (self.source/"fixture.txt").write_bytes(b"fictional")
        self.project=wp01.register(self.db,"Fictional",self.source,"generic",["inspect","test"])
        self.now=int(time.time())
        with wp01.transaction(self.db):
            self.db.execute("INSERT INTO mock_power VALUES(1,1,?)",(self.now+150,))

    def task(self,name="a",op="inspect",approved=True):
        wp01.import_task(self.db,{"task_id":name,"project_id":self.project,"operation":op,
                                  "content":"Fictional text. This text cannot run a program."})
        if approved:
            self.assertTrue(wp02.approval(self.db,name,"grant",self.now,120).get("recorded"))
            self.quota(name,self.now)

    def quota(self,name,now,used=10,phase="before"):
        q=wp02.MockQuota(["window"],"mock_included","included",0)
        q.update({"window":{"used":used,"observed_at":now,"reset_at":now+145}})
        return wp02.evaluate(self.db,name,q,now,phase)

    def plan_entry(self,name="a",priority=1,after=(),earliest=0,seconds=10):
        return dict(task_id=name,priority=priority,after=list(after),earliest=earliest,seconds=seconds)

    def prepared(self,name="a"):
        self.task(name)
        plan=wp03.make_plan(self.db,[self.plan_entry(name)],self.now,30)["plan_id"]
        w=ws.create(self.db,name,self.now,"copy",["fixture.txt"],[],clock=lambda:self.now)
        self.assertEqual(w.get("status"),"ready",w)
        return plan,w["workspace_id"]

    def requested(self,name="a"):
        plan,w=self.prepared(name)
        return wp03.request(self.db,plan,name,w,self.now)

    def supervised(self,run,mode="normal",hard_limit=30,hook=None):
        observed=wp03.supervise(self.db,self.runtime,run,mode,hard_limit,hook)
        self.assertTrue(observed["started"])
        self.assertEqual(observed["job"]["active"],0)
        self.detail.append(observed)
        self.assertEqual(self.db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(),[])
        return wp03.row(self.db,run)

    def stages(self,name="a"):
        return [tuple(r) for r in self.db.execute("SELECT stage,generation FROM stage_results WHERE task_id=? ORDER BY stage",(name,))]

    def test_mq016_candidate_only(self):
        self.task()
        plan=wp03.make_plan(self.db,[self.plan_entry()],self.now,30)
        self.assertTrue(plan["candidate"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM execution_runs").fetchone()[0],0)

    def test_mq017_priority(self):
        for name in "abc":
            self.task(name)
        plan=wp03.make_plan(self.db,[self.plan_entry("a",3),self.plan_entry("b",9),self.plan_entry("c",1)],self.now,30)
        self.assertEqual([i["task_id"] for i in plan["items"]],["b","a","c"])

    def test_mq018_dependencies(self):
        self.task("a")
        self.task("b")
        good=wp03.make_plan(self.db,[self.plan_entry("b",9,("a",)),self.plan_entry("a")],self.now,30)
        self.assertEqual([i["task_id"] for i in good["items"]],["a","b"])
        for items in ([self.plan_entry("a",after=("missing",))],
                      [self.plan_entry("a",after=("b",)),self.plan_entry("b",after=("a",))]):
            with self.assertRaises(ValueError):
                wp03.make_plan(self.db,items,self.now,30)

    def test_mq019_time_resources_and_prerequisite(self):
        self.task("a")
        self.task("b")
        with self.assertRaises(ValueError):
            wp03.make_plan(self.db,[self.plan_entry()],self.now,9)
        for entries in ([self.plan_entry("a",earliest=self.now+60)],
                        [self.plan_entry("a",after=("b",)),self.plan_entry("b")]):
            plan=wp03.make_plan(self.db,entries,self.now,30)["plan_id"]
            prepared=ws.create(self.db,"a",self.now,"copy",["fixture.txt"],[],clock=lambda:self.now)
            with self.assertRaises(ValueError):
                wp03.request(self.db,plan,"a",prepared["workspace_id"],self.now)

    def test_mq020_no_authorization_or_rejected_task(self):
        for name,op in (("a","inspect"),("b","shell")):
            self.task(name,op,approved=False)
            with self.assertRaises(ValueError):
                wp03.make_plan(self.db,[self.plan_entry(name)],self.now,30)
        self.assertEqual(self.db.execute("SELECT count(*) FROM execution_runs").fetchone()[0],0)

    def test_mq036_atomic_competing_claims(self):
        run=self.requested()
        barrier=threading.Barrier(2,timeout=5)
        wins=[]
        errors=[]
        def race(worker):
            try:
                with wp01.store() as db:
                    barrier.wait()
                    wins.append(wp03.claim(db,run,worker,self.now))
            except Exception as exc:
                errors.append(type(exc).__name__)
        threads=[threading.Thread(target=race,args=(i,),daemon=True) for i in ("one","two")]
        for thread in threads: thread.start()
        for thread in threads: thread.join(7)
        self.assertFalse(errors or any(t.is_alive() for t in threads))
        self.assertCountEqual(wins,[True,False])
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_claimed'").fetchone()[0],1)

    def test_mq037_controller_exit_while_supervised(self):
        run=self.requested()
        with Job() as harness, wp01.trusted_tool("python",sys.executable) as exe:
            script=str(Path(__file__).absolute())
            c=harness.start(exe,(script,"controller",str(self.runtime),run),self.runtime)
            s=harness.start(exe,(script,"supervisor",str(self.runtime),run),self.runtime)
            self.assertEqual(wait_exit(c,8),0)
            active=wp03.row(self.db,run)
            self.assertEqual(active["status"],"running")
            self.assertEqual(wait_exit(s,15),0)
            counts=harness.wait_empty(3)
            self.assertEqual(counts["active"],0)
            self.detail.append({"controller_exit":0,"controller_exited_while_worker_running":True,"harness_job":counts,
                                "worker_job":self.job_event(run)["job"]})
        self.assertEqual(wp03.row(self.db,run)["status"],"completed")

    def job_event(self,run):
        return next(json.loads(item[0]) for item in self.db.execute(
            "SELECT details FROM events WHERE kind='mock_stop_recorded' ORDER BY event_id DESC")
            if json.loads(item[0])["run_id"]==run)

    def test_mq038_independent_child_and_worker_deadlines(self):
        child=self.requested("a")
        self.assertEqual(self.supervised(child,"child-timeout")["stop_reason"],"child_timeout")
        self.assertLess(self.detail[0]["elapsed_seconds"],5.4)
        self.assertGreaterEqual(self.detail[0]["job"]["total"],2)
        stuck=self.requested("b")
        self.assertEqual(self.supervised(stuck,"hang",1.5)["stop_reason"],"worker_timeout")
        self.assertLess(self.detail[1]["elapsed_seconds"],3.5)

    def test_mq039_cancel_before_late_after_and_duplicate(self):
        early=self.requested("a")
        timestamp=time.time_ns()
        self.assertTrue(wp03.claim(self.db,early,"fixture",self.now))
        self.assertEqual(wp03.cancel(self.db,early,timestamp),"pending")
        self.assertEqual(wp03.cancel(self.db,early,timestamp+1),"pending")
        wp03.finish(self.db,early,"worker_timeout",timestamp+2,{"active":0,"total":1},90)
        self.assertEqual(wp03.row(self.db,early)["status"],"cancelled")
        self.assertEqual(self.job_event(early)["observed_reason"],"worker_timeout")
        late=self.requested("b")
        row=self.supervised(late,"hang",1,lambda detected:wp03.cancel(self.db,late,detected+1))
        self.assertEqual((row["status"],row["stop_reason"],row["cancel_result"]),("failed","worker_timeout","too_late"))
        normal=self.requested("c")
        self.assertEqual(self.supervised(normal)["status"],"completed")
        self.assertEqual(wp03.cancel(self.db,normal),"too_late")
        self.assertEqual(wp03.row(self.db,normal)["status"],"completed")

    def test_mq040_nonzero_and_normal_cleanup(self):
        failed=self.requested("a")
        self.assertEqual(self.supervised(failed,"fail")["status"],"failed")
        clean=self.requested("b")
        complete=self.supervised(clean)
        self.assertEqual((complete["status"],complete["stopped"],complete["cleanup"]),("completed",1,"retained"))
        self.assertEqual(self.stages("b"),[(1,1),(2,1),(3,1)])

    def test_mq046_crash_before_inside_and_after_commit(self):
        for name,mode,stages in (("a","preinsert",[(1,1)]),("b","uncommitted",[(1,1)]),
                                 ("c","committed",[(1,1),(2,1)])):
            run=self.requested(name)
            self.assertEqual(self.supervised(run,mode)["status"],"interrupted")
            self.assertEqual(self.stages(name),stages)

    def test_mq047_old_process_and_unknown_stop(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,"old",self.now))
        self.db.execute("UPDATE execution_runs SET heartbeat_at=1 WHERE run_id=?",(run,))
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,self.now)
        wp03.cancel(self.db,run)
        wp03.finish(self.db,run,"stop_unconfirmed",time.time_ns(),None,None)
        self.assertEqual((wp03.row(self.db,run)["status"],wp03.row(self.db,run)["cancel_result"]),("review","unconfirmed"))
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,self.now)

    def test_mq048_new_generation_and_old_submit(self):
        old=self.requested()
        before=self.supervised(old,"committed")
        new=wp03.recover(self.db,old,int(time.time()))
        with self.assertRaises(ValueError):
            wp03.checkpoint(self.db,old,before["worker_id"],3)
        self.assertEqual(self.supervised(new)["status"],"completed")
        self.assertEqual(self.stages(),[(1,1),(2,1),(3,2)])

    def test_mq049_retry_limit_and_denied_quota(self):
        old=self.requested("a")
        self.supervised(old,"preinsert")
        nxt=wp03.recover(self.db,old,int(time.time()))
        self.supervised(nxt,"preinsert")
        for ident in (old,nxt):
            with self.assertRaises(ValueError):
                wp03.recover(self.db,ident,int(time.time()))
        blocked=self.requested("b")
        self.supervised(blocked,"preinsert")
        self.quota("b",int(time.time()),95,"during")
        with self.assertRaises(ValueError):
            wp03.recover(self.db,blocked,int(time.time()))

    def test_mq050_unknown_outcome(self):
        old=self.requested()
        self.supervised(old,"uncommitted")
        self.assertIsNone(wp03.recover(self.db,old,int(time.time()),unknown=True))
        self.assertEqual(wp03.row(self.db,old)["status"],"review")

    def test_supervisor_abnormal_exit_kills_owned_tree(self):
        run=self.requested()
        with Job() as harness, wp01.trusted_tool("python",sys.executable) as exe:
            proc=harness.start(exe,(str(Path(__file__).absolute()),"supervisor",str(self.runtime),run),self.runtime)
            until(lambda: True if wp03.row(self.db,run)["child_started_at"] and harness.counts()["active"]>=3 else None,8)
            initial=harness.counts()
            _winapi.TerminateProcess(proc,77)
            self.assertEqual(wait_exit(proc,5),77)
            final=harness.wait_empty(5)
            self.detail.append({"supervisor_exit":77,"before":initial,"after":final})
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))

    def test_def005_publish_and_claim_boundary(self):
        self.task()
        for kind in ("expiry","revoke","scope"):
            at=self.now
            wp01.change_scope(self.db,self.project,["inspect","test"])
            wp02.approval(self.db,"a","grant",at,4)
            self.quota("a",at)
            original=ws.file_object
            changed=[]
            def hook(path):
                if not changed:
                    changed.append(True)
                    if kind=="revoke":
                        wp02.approval(self.db,"a","revoke",at+1)
                    if kind=="scope":
                        wp01.change_scope(self.db,self.project,["test"])
                return original(path)
            with patch.object(ws,"file_object",side_effect=hook):
                output=ws.create(self.db,"a",at,"copy",["fixture.txt"],[],clock=lambda:at+5 if kind=="expiry" else at+1)
            self.assertFalse(output["allowed"],kind)
            self.assertEqual(self.db.execute("SELECT status FROM workspaces WHERE workspace_id=?",(output["workspace_id"],)).fetchone()[0],"failed")
        wp01.change_scope(self.db,self.project,["inspect","test"])
        plan,w=self.prepared("b")
        run=wp03.request(self.db,plan,"b",w,self.now)
        wp02.approval(self.db,"b","revoke",self.now)
        self.assertFalse(wp03.claim(self.db,run,"refused",self.now))
        self.assertEqual(wp03.row(self.db,run)["status"],"blocked")

    def test_def001_transaction_failure_retry_and_rollback(self):
        run=self.requested()
        original=wp01.record
        hits=[]
        def event(db, event_type,*args,**kwargs):
            if event_type=="mock_stop_recorded" and not hits:
                hits.append(True)
                raise sqlite3.OperationalError("synthetic finalization failure")
            return original(db,event_type,*args,**kwargs)
        def callback(when):
            wp03.cancel(self.db,run,when-1)
        with patch.object(wp01,"record",side_effect=event):
            end=self.supervised(run,"hang",1,callback)
        self.assertTrue(hits)
        self.assertEqual((end["status"],end["cancel_result"],end["stopped"]),("cancelled","honored",1))
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_stop_recorded'").fetchone()[0],1)

    def test_mid_stage_mock_policies(self):
        for name,kind in (("a","quota"),("b","revoked"),("c","power"),("d","time"),("e","stale"),("f","fee")):
            self.db.execute("UPDATE mock_power SET ac=1,deadline=?",(int(time.time())+120,))
            run=self.requested(name)
            triggered=[]
            failures=[]
            def change():
                try:
                    with wp01.store() as db:
                        until(lambda: True if wp03.row(db,run)["child_started_at"] else None,6)
                        now=int(time.time())
                        triggered.append(time.monotonic())
                        if kind=="revoked":
                            wp02.approval(db,name,"revoke",now)
                        elif kind in ("power","time"):
                            with wp01.transaction(db):
                                db.execute("UPDATE mock_power SET ac=?,deadline=?",(0 if kind=="power" else 1,now))
                        else:
                            provider=wp02.MockQuota(["a"],"mock_included","bad" if kind=="fee" else "included",0)
                            provider.update({"a":{"used":98 if kind=="quota" else 10,
                                                  "observed_at":now-91 if kind=="stale" else now,"reset_at":now+150}})
                            wp02.evaluate(db,name,provider,now,"during")
                except Exception as exc:
                    failures.append(type(exc).__name__)
            t=threading.Thread(target=change,daemon=True)
            t.start()
            final=self.supervised(run,"long")
            t.join(7)
            self.assertFalse(failures or t.is_alive())
            self.assertTrue(triggered)
            self.detail[-1]["mutation_to_cleanup_seconds"]=round(time.monotonic()-triggered[0],3)
            self.detail[-1]["policy_case"]=kind
            self.assertEqual(final["status"],"blocked")
            self.assertEqual(self.stages(name),[])

    def test_def006_clean_diagnostics_in_no_home_process(self):
        import os
        system=os.environ["SystemRoot"]
        env={"SystemRoot":system,"WINDIR":system,"PATH":str(Path(system)/"System32"),
             "TEMP":str(self.runtime),"TMP":str(self.runtime)}
        token="opaque-synthetic@example.invalid"
        cases=[(("--help",),None,0),
               (("projects",),None,0),
               (("task-import",),b'{"content":"opaque-synthetic@example.invalid"',2),
               (("project-add","X","Y","--kind",token,"--allow","inspect"),None,2),
               (("projects","--"+r"C:\Users\Fictional QA\opaque"),None,2),
               (("project-add","X"),None,2)]
        args=[str(wp01.ROOT/"src/wp01.py"),"--wp03-fixture",self.runtime.name]
        with wp01.trusted_tool("python",sys.executable) as python:
            for command,data,expected in cases:
                result=subprocess.run([str(python),"-E","-B",*args,*command],env=env,cwd=self.runtime,
                                      input=data,capture_output=True,timeout=8)
                text=(result.stdout+result.stderr).decode("utf-8","replace")
                self.assertEqual(result.returncode,expected,text)
                self.assertNotIn(token,text)
                self.assertNotIn("Traceback",text)
                self.assertNotIn(str(wp01.ROOT),text)
        self.detail.append({"cases":len(cases),"home_environment":"absent","exit_codes":[0,0,2,2,2,2]})


    def test_stage_boundary_stale_quota_and_database_lock(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,"fixture",self.now))
        wp03.checkpoint(self.db,run,"fixture",1)
        with wp01.store() as competing:
            competing.execute("BEGIN IMMEDIATE")
            self.db.execute("PRAGMA busy_timeout=20")
            try:
                with self.assertRaises(sqlite3.OperationalError):
                    wp03.checkpoint(self.db,run,"fixture",2)
            finally:
                competing.rollback()
                self.db.execute("PRAGMA busy_timeout=2000")
        self.quota("a",int(time.time())-91,10,"during")
        with self.assertRaises(ValueError):
            wp03.checkpoint(self.db,run,"fixture",2)
        self.assertEqual(self.stages(),[(1,1)])
        self.detail.append({"lock_rollback":True,"inter_stage_stale_quota_refused":True})

    def test_completion_timestamp_precedes_cancel_during_cleanup(self):
        run=self.requested()
        status=self.supervised(run,"normal",hook=lambda when:wp03.cancel(self.db,run,when))
        self.assertEqual(status["status"],"completed")
        self.assertEqual(status["cancel_result"],"too_late")

    def test_migration_two_paths_and_atomic_ddl(self):
        def tables(db):
            return list(db.execute("SELECT name,sql FROM sqlite_schema WHERE sql NOT NULL ORDER BY name"))
        for start in (1,2):
            with closing(sqlite3.connect(":memory:",isolation_level=None)) as db:
                if start==1:
                    db.executescript((ROOT/"src/schema.sql").read_text(encoding="utf-8"))
                else:
                    wp02.initialize(db)
                db.execute("INSERT INTO projects VALUES('old','fixture','C:/fictional','generic','[]','a','a')")
                db.execute("INSERT INTO tasks VALUES('old','old','shell','mock',?,'rejected','scope','a','a')",("0"*64,))
                db.execute("INSERT INTO events(kind,details,created_at) VALUES('old','{}','a')")
                wp03.migrate(db)
                wp03.migrate(db)
                self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],3)
                self.assertEqual(db.execute("SELECT task_id,status FROM tasks").fetchone(),("old","rejected"))
                self.assertEqual(db.execute("SELECT kind FROM events").fetchone()[0],"old")
                self.assertEqual(tables(db),[tuple(x) for x in tables(self.db)])
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
        with closing(sqlite3.connect(":memory:",isolation_level=None)) as db:
            wp02.initialize(db)
            def bad(db,name):
                db.execute("CREATE TABLE injected(id)")
                raise sqlite3.OperationalError("injected DDL error")
            with patch.object(wp02,"apply_sql",side_effect=bad):
                with self.assertRaises(sqlite3.OperationalError):
                    wp03.migrate(db)
            self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0],2)
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_schema WHERE name='injected'").fetchone())


if __name__=="__main__":
    if len(sys.argv)==4 and sys.argv[1] in ("controller","supervisor"):
        child_fixture(*sys.argv[1:])
    else:
        sys.argv[1:]=[]
        outcome=unittest.main(verbosity=2,exit=False).result
        (ROOT/"evidence"/("wp03-observations-"+uuid4().hex[:8]+".json")).write_text(
            json.dumps({"tests":outcome.testsRun,"fail":len(outcome.failures),"error":len(outcome.errors),
                        "skip":len(outcome.skipped),"observations":RESULTS},indent=2),encoding="utf-8")
        raise SystemExit(0 if outcome.wasSuccessful() else 1)
