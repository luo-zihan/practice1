"""Focused R01 tests. Process actions are fixed synthetic fixture stages."""
from contextlib import contextmanager
import hashlib
import json
import sqlite3
import sys
import threading
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

from pathlib import Path
sys.path.insert(0,str(Path(__file__).absolute().parent))
import test_wp03 as original
import wp01
import wp02
import wp03
import workspace_guard as ws
import stop_journal
from execution_job import Job, until, wait_exit


class RepairTests(original.WP03Tests):
    def markers(self):
        return sorted(self.runtime.glob("mock-work-*.marker"))

    def stopped(self, result):
        self.assertEqual(result["job"]["active"],0)
        self.detail.append(result)

    def test_a01_a02_a03_revocation_before_ordered_launch(self):
        for name, position in (("a","before"),("b","old_gap"),("c","suspended")):
            run=self.requested(name)
            native=Job.start
            used=[]
            def replace(job,*args,launch_guard=None,**kwargs):
                def revoke():
                    used.append(position)
                    wp02.approval(self.db,name,"revoke",int(time.time()))
                if position=="before":
                    revoke()
                elif position=="old_gap":
                    # A preliminary observation is valid, but the real
                    # serialized permission must see the intervening revoke.
                    wp03.launch_owner(self.db,run,wp03.row(self.db,run)["worker_id"])
                    revoke()
                else:
                    kwargs["before_resume"]=revoke
                return native(job,*args,launch_guard=launch_guard,**kwargs)
            with patch.object(Job,"start",replace):
                result=wp03.supervise(self.db,self.runtime,run)
            self.stopped(result)
            self.assertEqual(used,[position])
            self.assertEqual(wp03.row(self.db,run)["status"],"blocked")
            self.assertEqual(self.markers(),[])

    def test_a04_expiry_at_real_stage_launch(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,"worker",self.now))
        wp03.checkpoint(self.db,run,"worker",1)
        # Preserve committed first stage, then advance the gate's fixture clock.
        now=wp02.latest(self.db,"a")["expires_at"]
        permit=uuid4().hex
        with Job() as job, wp01.trusted_tool("python",sys.executable) as python:
            with patch.object(wp03.time,"time",return_value=now):
                with self.assertRaises(ValueError):
                    job.start(python,(str(Path(wp03.__file__)),"--internal-stage",str(self.runtime),
                                      run,"worker","2",permit,"normal"),self.runtime,
                              launch_guard=lambda:wp03.launch_gate(self.db,run,"worker",2,permit))
            self.assertEqual(job.wait_empty(2)["active"],0)
        self.assertEqual(self.stages(),[(1,1)])
        self.assertEqual(self.markers(),[])

    def test_a05_a06_workspace_and_scope(self):
        original.WP03Tests.test_def005_publish_and_claim_boundary(self)
        # Validate scope change after ready even without revoking the grant.
        plan,target=self.prepared("c")
        run=wp03.request(self.db,plan,"c",target,self.now)
        wp01.change_scope(self.db,self.project,["test"])
        self.assertFalse(wp03.claim(self.db,run,"scope-rejected",self.now))
        self.assertFalse(self.markers())

    def test_a07_replaced_grant_is_not_a_permit(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,"worker",self.now))
        self.assertTrue(wp02.approval(self.db,"a","grant",self.now,100)["recorded"])
        with self.assertRaisesRegex(ValueError,"version"):
            with wp03.launch_gate(self.db,run,"worker",1,uuid4().hex):
                self.fail("old authorization admitted")
        self.assertFalse(self.markers())

    def test_a08_revocation_ordered_after_committed_launch(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,"winner",self.now))
        self.assertFalse(wp03.claim(self.db,run,"loser",self.now))
        native_write=threading.Event()
        entered=threading.Event()
        changes=[]
        def writer():
            try:
                with wp01.store() as db:
                    entered.set()
                    native_write.wait(4)
                    changes.append(wp02.approval(db,"a","revoke",int(time.time()))["recorded"])
            except Exception as exc:
                changes.append(type(exc).__name__)
        t=threading.Thread(target=writer,daemon=True)
        t.start()
        self.assertTrue(entered.wait(4))
        permit=uuid4().hex
        with wp03.launch_gate(self.db,run,"winner",0,permit):
            native_write.set()
            time.sleep(.06)
            self.assertEqual(changes,[])
        t.join(5)
        self.assertEqual(changes,[True])
        kinds=[r[0] for r in self.db.execute("SELECT kind FROM events WHERE kind IN ('mock_launch_permitted','approval_changed') ORDER BY event_id")]
        self.assertEqual(kinds[-2:],["mock_launch_permitted","approval_changed"])
        with self.assertRaises(ValueError):
            wp03.consume_launch(self.db,run,"winner",0,permit)
        self.assertFalse(self.markers())

    def test_a09_recovery_rechecks_revocation(self):
        old=self.requested()
        self.supervised(old,"preinsert")
        wp02.approval(self.db,"a","revoke",int(time.time()))
        with self.assertRaises(ValueError):
            wp03.recover(self.db,old,int(time.time()))
        self.assertEqual(self.db.execute("SELECT count(*) FROM execution_runs").fetchone()[0],1)

    def test_a10_b15_normal_markers_and_durable_stop(self):
        run=self.requested()
        state=self.supervised(run)
        self.assertEqual(state["status"],"completed")
        self.assertEqual(len(self.markers()),3)
        self.assertTrue(all(p.read_bytes()==b"fictional stage started\n" for p in self.markers()))
        receipt=stop_journal.read(self.runtime,state)
        self.assertEqual(receipt["job"]["active"],0)
        self.assertEqual(wp03.reconcile(self.db,self.runtime,run)["duplicate"],True)

    def test_a11_revoke_after_real_marker(self):
        run=self.requested()
        changed=[]
        def revoke_after_marker():
            with wp01.store() as db:
                until(lambda: True if self.markers() else None,7)
                changed.append(time.monotonic())
                wp02.approval(db,"a","revoke",int(time.time()))
        t=threading.Thread(target=revoke_after_marker,daemon=True)
        t.start()
        end=self.supervised(run,"long")
        t.join(8)
        self.assertFalse(t.is_alive())
        self.assertTrue(changed)
        self.assertEqual(end["status"],"blocked")
        self.assertEqual(len(self.markers()),1)
        self.assertEqual(self.stages(),[])

    def test_a12_commit_failure_after_resume_stops_without_permit(self):
        run=self.requested()
        native=Job.start
        def start(job,*args,launch_guard=None,**kwargs):
            @contextmanager
            def rolled_back():
                with launch_guard():
                    yield
                    raise sqlite3.OperationalError("injected launch commit failure")
            return native(job,*args,launch_guard=rolled_back,**kwargs)
        with patch.object(Job,"start",start):
            result=wp03.supervise(self.db,self.runtime,run)
        self.stopped(result)
        self.assertEqual(wp03.row(self.db,run)["status"],"blocked")
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_launch_permitted'").fetchone()[0],0)
        self.assertFalse(self.markers())
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))

    def fail_stops(self,run,reason="hang",include_cancel=True):
        native=wp01.record
        attempts=[]
        counts=[]
        native_stop=Job.stop
        def reject_event(db,event_type,*args,**kwargs):
            if event_type=="mock_stop_recorded":
                attempts.append(event_type)
                raise sqlite3.OperationalError("continuous final-event write failure")
            return native(db,event_type,*args,**kwargs)
        def record_stop(job,seconds):
            observed=native_stop(job,seconds)
            counts.append(observed)
            return observed
        hook=(lambda observed:wp03.cancel(self.db,run,observed+1)) if include_cancel else None
        with patch.object(wp01,"record",side_effect=reject_event),patch.object(Job,"stop",record_stop):
            with self.assertRaises(sqlite3.OperationalError):
                wp03.supervise(self.db,self.runtime,run,reason,1 if reason=="hang" else 10,hook)
        self.assertEqual(attempts,["mock_stop_recorded","mock_stop_recorded"])
        # Nonzero natural exit may already be empty and does not call Job.stop.
        proof=stop_journal.read(self.runtime,wp03.row(self.db,run))
        self.assertEqual(proof["job"]["active"],0)
        self.assertTrue(all(j["active"]==0 for j in counts))
        self.detail.append({"stop_write_attempts":len(attempts),"owned_jobs":counts})

    def test_b01_retry_one_failure(self):
        original.WP03Tests.test_def001_transaction_failure_retry_and_rollback(self)

    def test_b02_b03_b04_b05_b06_b12_b13_b14_outage_and_idempotence(self):
        run=self.requested()
        self.fail_stops(run)
        pending=wp03.run_view(self.db,self.runtime,run)
        self.assertEqual((pending["status"],pending["cancel_result"]),("review_pending","pending"))
        self.assertTrue(pending["reconciliation_required"])
        with wp01.trusted_tool("python",sys.executable) as python:
            args=("-E","-B",str(wp01.ROOT/"src/wp01.py"),"--wp03-fixture",self.runtime.name,"run-status",run)
            mode,code,output=wp01.inspector.run_in_windows_job(python,args,8,cwd=self.runtime)
        self.assertEqual((mode,code),("ok",0))
        self.assertEqual(json.loads(output)["status"],"review_pending")
        self.detail.append({"command":"<APPROVED_PYTHON> -E -B src/wp01.py --wp03-fixture <FIXTURE> run-status <RUN_ID>",
                            "exit_code":code,"timeout_seconds":8,"status":"review_pending"})
        proof=stop_journal.read(self.runtime,wp03.row(self.db,run))
        self.assertEqual(proof["reason"],"worker_timeout")
        self.assertEqual(proof["job"]["active"],0)
        self.assertFalse(wp03.claim(self.db,run,"new",int(time.time())))
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))
        first=wp03.reconcile(self.db,self.runtime,run)
        self.assertEqual(first,{"status":"failed","reconciled":True,"duplicate":False})
        self.assertEqual(wp03.reconcile(self.db,self.runtime,run)["duplicate"],True)
        after=wp03.row(self.db,run)
        self.assertEqual((after["cancel_result"],after["stop_reason"],after["stopped"]),("too_late","worker_timeout",1))
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_stop_recorded'").fetchone()[0],1)

    def test_b07_old_generation_refused(self):
        run=self.requested()
        self.assertEqual(self.supervised(run,"preinsert")["status"],"interrupted")
        wp03.recover(self.db,run,int(time.time()))
        with self.assertRaisesRegex(ValueError,"superseded"):
            wp03.reconcile(self.db,self.runtime,run)

    def test_b08_b09_identity_and_incomplete_receipt(self):
        first=self.requested("a")
        self.supervised(first)
        second=self.requested("b")
        self.assertTrue(wp03.claim(self.db,second,"different",self.now))
        _,wrong=stop_journal.path_for(self.runtime,second)
        with self.assertRaisesRegex(ValueError,"unavailable"):
            wp03.reconcile(self.db,self.runtime,second)
        proof=stop_journal.read(self.runtime,wp03.row(self.db,first))
        # Re-encode a synthetic mismatching receipt so integrity alone is not sufficient.
        for altered in (dict(proof,run_id=first),dict(proof,run_id=second,task_id="wrong")):
            integrity=hashlib.sha256(stop_journal.canonical(altered)).hexdigest()
            wrong.write_bytes(stop_journal.canonical({"receipt":altered,"sha256":integrity}))
            with self.assertRaisesRegex(ValueError,"identity"):
                wp03.reconcile(self.db,self.runtime,second)
        wrong.write_bytes(b'{"receipt":{}}')
        with self.assertRaisesRegex(ValueError,"invalid"):
            wp03.reconcile(self.db,self.runtime,second)
        self.assertEqual(wp03.run_view(self.db,self.runtime,second)["status"],"running_unverified")

    def test_b10_total_persistence_failure_keeps_block(self):
        run=self.requested()
        with patch.object(stop_journal,"publish",side_effect=OSError("simulated independent storage failure")), \
             patch.object(wp03,"finish",side_effect=sqlite3.OperationalError("simulated DB failure")):
            with self.assertRaises(sqlite3.OperationalError):
                wp03.supervise(self.db,self.runtime,run,"hang",1)
        self.assertIsNone(stop_journal.read(self.runtime,wp03.row(self.db,run)))
        self.assertEqual(wp03.run_view(self.db,self.runtime,run)["status"],"running_unverified")
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))

    def test_b11_atomic_reconcile_and_no_automatic_restart(self):
        run=self.requested()
        self.fail_stops(run,"preinsert",include_cancel=False)
        with patch.object(wp01,"record",side_effect=sqlite3.OperationalError("injected reconciliation update failure")):
            with self.assertRaises(sqlite3.OperationalError):
                wp03.reconcile(self.db,self.runtime,run)
        self.assertEqual(wp03.row(self.db,run)["stopped"],0)
        self.assertEqual(wp03.reconcile(self.db,self.runtime,run)["status"],"interrupted")
        self.assertEqual(self.stages(),[(1,1)])
        with self.assertRaisesRegex(ValueError,"manual review"):
            wp03.recover(self.db,run,int(time.time()))
        self.assertEqual(self.db.execute("PRAGMA integrity_check").fetchone()[0],"ok")
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(),[])


if __name__=="__main__":
    own=[name for name in vars(RepairTests) if name.startswith("test_")]
    suite=unittest.TestSuite(RepairTests(name) for name in own)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    original.ROOT.joinpath("evidence","wp03_r01_targeted_observations-"+uuid4().hex[:8]+".json").write_text(
        json.dumps({"tests":result.testsRun,"fail":len(result.failures),"error":len(result.errors),
                    "skip":len(result.skipped),"observations":original.RESULTS},indent=2),encoding="utf-8")
    raise SystemExit(0 if result.wasSuccessful() else 1)
