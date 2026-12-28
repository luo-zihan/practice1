"""WP04-R01 defect regressions against the formal persistence and reporting paths."""
import json
from pathlib import Path
import sqlite3
import sys
import time
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).absolute().parent))
from test_wp04 import WP04Tests, Job, qa, reports, power, wp01, wp03, stop_journal
from test_wp03 import RESULTS, ROOT


class RepairChecks(WP04Tests):
    def transcript_fixture(self):
        run = self.requested()
        self.assertEqual(self.supervised(run)['status'],'completed')
        item = self.db.execute('SELECT transcript FROM qa_results WHERE run_id=?',(run,)).fetchone()
        return run,json.loads(item['transcript'])

    def reassess(self, run, transcript, code=0, active=0):
        with wp01.transaction(self.db):
            self.db.execute("UPDATE qa_results SET transcript=?,exit_code=NULL,job_active=NULL,verdict='pending' WHERE run_id=?",
                            (transcript,run))
        qa.record_exit(self.db,run,code,active)
        stored=self.db.execute('SELECT verdict FROM qa_results WHERE run_id=?',(run,)).fetchone()[0]
        result=qa.view(self.db,run)
        self.assertEqual(stored,result['verdict'])
        self.assertEqual(result['verdict'],'review')
        self.assertNotIn('command',result)
        return result['reason']

    def test_q01_q02_q03_q04_q09_invalid_modes_rejected_on_save(self):
        run,data=self.transcript_fixture()
        alterations=[{k:v for k,v in data.items() if k!='mode'}]+[
            dict(data,mode=v) for v in (None,'','arbitrary','long',{},False)]
        for alteration in alterations:
            with self.subTest(mode=alteration.get('mode','<missing>')):
                reason=self.reassess(run,json.dumps(alteration))
                self.detail.append(dict(reason=reason, mode=alteration.get('mode','<missing>')))
        self.assertEqual(qa.assess(json.dumps(dict(protocol=1,cases=qa.PLAN,mode=None)),0,0),'review')
        duplicate=json.dumps(data).replace('"mode": "normal"','"mode": null, "mode": "normal"')
        self.reassess(run,duplicate)

    def test_q05_q06_q07_incomplete_qa_and_exit_conflicts(self):
        run,data=self.transcript_fixture()
        missing=dict(data,cases={k:v for k,v in data['cases'].items() if k!='foreign_keys'})
        for evidence,code,active in [(json.dumps(missing),0,0),(json.dumps(data),3,0),
                                     (json.dumps(data),0,1),(json.dumps(data),None,0),
                                     (json.dumps(data),0,None),('invalid JSON',0,0)]:
            self.detail.append(dict(reason=self.reassess(run,evidence,code,active),exit=code,active=active))

    def test_q08_wrong_execution_provenance(self):
        run,data=self.transcript_fixture()
        for field,value in [('task_id','other'),('run_id','other'),('worker_id','other'),('permit','other'),
                            ('generation',2),('generation',True),('tool','unknown'),('operation','test')]:
            with self.subTest(field=field,value=value):
                invalid=dict(data,binding=dict(data['binding'],**{field:value}))
                self.assertEqual(self.reassess(run,json.dumps(invalid)),'qa_execution_binding_mismatch')

    def test_q09_decision_and_event_transaction(self):
        run,data=self.transcript_fixture()
        self.db.execute("UPDATE qa_results SET verdict='pending',exit_code=NULL,job_active=NULL WHERE run_id=?",(run,))
        count=self.db.execute("SELECT count(*) FROM events WHERE kind='mock_qa_recorded'").fetchone()[0]
        native=wp01.record
        def fail(db,kind,*args,**kwargs):
            if kind=='mock_qa_recorded':
                raise sqlite3.OperationalError('fixture event persistence fault')
            return native(db,kind,*args,**kwargs)
        with patch.object(wp01,'record',fail), self.assertRaises(sqlite3.OperationalError):
            qa.record_exit(self.db,run,0,0)
        self.assertEqual(self.db.execute('SELECT verdict FROM qa_results WHERE run_id=?',(run,)).fetchone()[0],'pending')
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_qa_recorded'").fetchone()[0],count)
        self.assertEqual(qa.view(self.db,run)['verdict'],'review')
        self.detail.append(dict(rolled_back=True,integrity=qa.integrity(self.db)))

    def test_q10_q11_real_exit_contracts(self):
        self.test_e01_twelve_module_candidate_and_handoff()
        self.test_approved_negative_plan_actual_nonzero_exit()

    def test_q12_legacy_pass_is_review_without_changing_row(self):
        self.task('a')
        self.task('b')
        plan=wp03.make_plan(self.db,[self.plan_entry('a'),self.plan_entry('b',after=['a'])],self.now,30)['plan_id']
        from test_wp03 import ws
        work={k:ws.create(self.db,k,self.now,'copy',['fixture.txt'],[])['workspace_id'] for k in ('a','b')}
        run=wp03.request(self.db,plan,'a',work['a'],self.now)
        self.assertEqual(self.supervised(run)['status'],'completed')
        transcript=json.dumps(dict(protocol=1,cases=qa.PLAN,mode='normal'))
        self.db.execute('UPDATE qa_results SET transcript=? WHERE run_id=?',(transcript,run))
        before=dict(self.db.execute('SELECT * FROM qa_results WHERE run_id=?',(run,)).fetchone())
        report=self.saved_report(run)
        self.assertEqual(report['execution']['status'],'completed')
        self.assertEqual((report['qa']['verdict'],report['qa']['recorded_verdict']),('review','passed'))
        self.assertEqual(report['delivery'],'pending_human_review')
        handoff=self.cli('handoff',run,parse=False)
        self.assertIn('qa_pending_or_unsuccessful',handoff)
        with self.assertRaisesRegex(ValueError,'prerequisite_incomplete'):
            wp03.request(self.db,plan,'b',work['b'],int(time.time()))
        self.assertEqual(dict(self.db.execute('SELECT * FROM qa_results WHERE run_id=?',(run,)).fetchone()),before)

    def pending_stop(self, run):
        native=wp01.record
        def fail(db,kind,*args,**kwargs):
            if kind=='mock_stop_recorded':
                raise sqlite3.OperationalError('fixture terminal database failure')
            return native(db,kind,*args,**kwargs)
        with patch.object(wp01,'record',fail), self.assertRaises(sqlite3.OperationalError):
            wp03.supervise(self.db,self.runtime,run,'hang',1,lambda at:wp03.cancel(self.db,run,at+1))

    def test_r01_r08_conflicting_row_and_terminal_evidence(self):
        run=self.requested()
        self.supervised(run)
        with wp01.transaction(self.db):
            self.db.execute("UPDATE execution_runs SET status='review',stopped=0,cleanup='unconfirmed',cancel_result='unconfirmed' WHERE run_id=?",
                            (run,))
        result=self.saved_report(run)['execution']
        stop=result['stop']
        self.assertEqual((result['status'],stop['state'],stop['confirmed']),('review_pending','conflict_review',None))
        self.assertFalse(stop['database_confirmed'])
        self.assertEqual(stop['receipt_observation']['job']['active'],0)
        self.assertEqual(result['cancel_result'],'unconfirmed')
        self.detail.append(result)

    def test_r02_r03_r09_r15_pending_reconciliation(self):
        run=self.requested()
        self.pending_stop(run)
        result=self.saved_report(run)['execution']
        self.assertEqual((result['status'],result['stop']['reconciliation']),('review_pending','pending'))
        self.assertIsNone(result['stop']['confirmed'])
        self.assertEqual(result['stop']['receipt_observation']['job']['active'],0)
        self.assertEqual(result['cancel_result'],'pending')
        self.assertFalse(wp03.claim(self.db,run,'fixture-reclaim',int(time.time())))
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))
        self.detail.append(result)
        self.assertEqual(self.cli('reconcile',run)['status'],'failed')
        self.assertEqual(reports.read(self.db,self.runtime,run)['status'],'stale')
        result=self.saved_report(run)['execution']
        self.assertEqual((result['status'],result['stop']['confirmed'],result['stop']['reconciliation']),
                         ('failed',True,'reconciled'))
        self.assertEqual(result['cancel_result'],'too_late')
        self.assertEqual(result['recorded_stop_reason'],'worker_timeout')
        self.detail.append(result)

    def test_r04_superseded_receipt(self):
        old=self.requested()
        self.assertEqual(self.supervised(old,'preinsert')['status'],'interrupted')
        new=wp03.recover(self.db,old,int(time.time()))
        self.assertEqual(self.supervised(new)['status'],'completed')
        old_stop=self.saved_report(old)['execution']['stop']
        self.assertEqual((old_stop['state'],old_stop['receipt_status'],old_stop['confirmed']),
                         ('conflict_review','superseded',None))
        self.assertTrue(self.saved_report(new)['execution']['stop']['confirmed'])

    def test_r05_r06_r07_inapplicable_receipts(self):
        import hashlib
        run=self.requested()
        self.supervised(run)
        current=wp03.row(self.db,run)
        original=stop_journal.read(self.runtime,current)
        _,path=stop_journal.path_for(self.runtime,run)
        for changed in (dict(original,task_id='wrong-task'),dict(original,run_id='0'*32)):
            path.write_bytes(stop_journal.canonical(
                dict(receipt=changed,sha256=hashlib.sha256(stop_journal.canonical(changed)).hexdigest())))
            stop=self.saved_report(run)['execution']['stop']
            self.assertEqual((stop['receipt_status'],stop['confirmed']),('invalid',None))
        path.write_bytes(b'{"receipt":')
        self.assertEqual(self.saved_report(run)['execution']['stop']['receipt_status'],'invalid')
        path.unlink()
        missing=self.saved_report(run)['execution']['stop']
        self.assertEqual((missing['receipt_status'],missing['confirmed']),('missing',None))

    def test_r08_terminal_event_versus_receipt(self):
        run=self.requested()
        self.supervised(run)
        event=self.db.execute("SELECT event_id,details FROM events WHERE kind='mock_stop_recorded'").fetchone()
        details=json.loads(event['details'])
        details['exit_code']=90
        self.db.execute('UPDATE events SET details=? WHERE event_id=?',(json.dumps(details),event['event_id']))
        stop=self.saved_report(run)['execution']['stop']
        self.assertTrue(stop['database_confirmed'])
        self.assertEqual((stop['state'],stop['confirmed']),('conflict_review',None))

    def test_r10_dual_storage_failure(self):
        run=self.requested()
        stops=[]
        native_stop=Job.stop
        def observe(job, seconds):
            counts=native_stop(job,seconds)
            stops.append(counts)
            return counts
        with patch.object(Job,'stop',observe), patch.object(
                stop_journal,'publish',side_effect=OSError('fixture journal fault')), patch.object(
                wp03,'finish',side_effect=sqlite3.OperationalError('fixture DB fault')):
            with self.assertRaises(sqlite3.OperationalError):
                wp03.supervise(self.db,self.runtime,run,'hang',1)
        self.assertEqual(stops[-1]['active'],0)
        self.detail.append(dict(job=stops[-1],durable_stop=False))
        value=self.saved_report(run)
        self.assertEqual(value['execution']['status'],'running_unverified')
        self.assertIsNone(value['execution']['stop']['confirmed'])
        self.assertEqual(value['delivery'],'pending_human_review')
        with self.assertRaises(ValueError):
            wp03.recover(self.db,run,int(time.time()))

    def test_r11_cancellation_before_launch(self):
        run=self.requested()
        self.assertEqual(wp03.cancel(self.db,run),'honored')
        result=self.saved_report(run)['execution']
        self.assertEqual((result['status'],result['cancel_result'],result['stop']['state']),
                         ('cancelled','honored','not_started'))
        self.assertIsNone(result['stop']['confirmed'])

    def test_r11_r12_r13_r14_consistency_and_no_control_rewrite(self):
        run=self.requested()
        self.supervised(run)
        def control():
            return {t:[tuple(x) for x in self.db.execute('SELECT * FROM '+t)] for t in
                    ('execution_runs','events','tasks','qa_results','stage_results','power_leases','workspaces')}
        before=control()
        generation=reports.publish(self.db,self.runtime,run)
        current=reports.read(self.db,self.runtime,run)
        self.assertEqual(current['generation'],generation)
        stop=current['data']['source']['execution']['stop']
        self.assertEqual((stop['state'],stop['confirmed'],stop['reconciliation']),('confirmed',True,'recorded'))
        self.assertEqual(reports.markdown(current['data']),current['markdown'])
        self.assertEqual(self.cli('handoff',run,parse=False),current['markdown'])
        self.assertEqual(control(),before)
        self.assertEqual(qa.integrity(self.db),(True,True))
        (ROOT/'evidence'/'wp04_r01_handoff.md').write_text(current['markdown'],encoding='utf-8')
        self.detail.append(dict(control_unchanged=True,integrity='ok',fk_violations=0,stop=stop))


if __name__=='__main__':
    own=[name for name in vars(RepairChecks) if name.startswith('test_')]
    suite=unittest.TestSuite(RepairChecks(name) for name in own)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    (ROOT/'evidence'/'wp04_r01_observations.json').write_text(json.dumps(RESULTS,ensure_ascii=False,indent=2),encoding='utf-8')
    raise SystemExit(0 if result.wasSuccessful() else 1)
