"""Bounded WP04 module, fault and candidate workflow checks."""
import json
from pathlib import Path
import sqlite3
import sys
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).absolute().parent))
import test_wp03 as fixtures
from test_wp03 import RESULTS, Job, wp01, wp02, wp03, ws, until
import power_guard as power
import qa_runner as qa
import report_generator as reports
import stop_journal
import wp04


class WP04Tests(fixtures.WP03Tests):
    def setUp(self):
        super().setUp()
        self.assertEqual(wp04.enable(self.runtime)['schema'],4)
        self.db.execute("INSERT INTO power_policy VALUES(1,'absent',NULL,30)")

    def cli(self, verb, *args, expected=0, parse=True):
        with wp01.trusted_tool('python',sys.executable) as python:
            command=('-E','-B',str(fixtures.ROOT/'src/wp01.py'),'--wp03-fixture',self.runtime.name,verb,*args)
            state, code, raw=wp01.inspector.run_in_windows_job(python,command,15,cwd=self.runtime)
        self.assertEqual((state,code),('ok' if expected==0 else 'nonzero exit',expected),raw.decode('utf-8','replace'))
        self.detail.append(dict(command=['<APPROVED_PYTHON>','-E','-B','<MVP>/src/wp01.py',
                                         '--wp03-fixture','<FIXTURE>',verb,
                                         *('<APPROVED_GIT>' if arg==fixtures.GIT else arg for arg in args)],
                                exit_code=code,hard_timeout_seconds=15))
        return json.loads(raw) if parse else raw.decode('utf-8').replace('\r\n','\n')

    def saved_report(self, run):
        generation=reports.publish(self.db,self.runtime,run)
        current=reports.read(self.db,self.runtime,run)
        self.assertEqual((current['status'],current['generation']),('current',generation))
        return current['data']['source']

    def test_e01_twelve_module_candidate_and_handoff(self):
        environment=self.cli('inspect','--git',fixtures.GIT)
        self.assertIn('generation',environment)
        reading=wp01.inspector.power()
        self.detail.append(dict(read_only_power_status=reading[0], reading=reading[1]))
        private='synthetic-qa@example.invalid'
        self.source.joinpath('fixture.txt').write_text(private,encoding='utf-8')
        self.cli('approval-grant', self.task_with_private_content(private),'--seconds','120')
        now=int(time.time())
        self.quota('private-fixture',now)
        plan=wp03.make_plan(self.db,[self.plan_entry('private-fixture')],now,30)['plan_id']
        w=self.cli('workspace-create','private-fixture','--kind','copy','--file','fixture.txt')
        run=self.cli('request',plan,'private-fixture',w['workspace_id'])['run_id']
        self.assertEqual(self.cli('qa-run',run)['verdict'],'passed')
        state=self.cli('run-status',run)
        self.assertEqual((state['status'],state['stopped']),('completed',1))
        self.assertEqual(self.cli('power-status',run)['cleanup'],'released')
        self.assertEqual(self.stages('private-fixture'),[(1,1),(2,1),(3,1)])
        proof=stop_journal.read(self.runtime,wp03.row(self.db,run))
        self.assertEqual(proof['job']['active'],0)
        self.assertEqual(qa.view(self.db,run)['cases'],qa.PLAN)
        self.assertEqual(self.cli('qa-status',run)['job_active'],0)
        self.cli('report',run)
        self.assertEqual(self.cli('report-status',run)['status'],'current')
        handoff=self.cli('handoff',run,parse=False)
        self.assertIn('pending_human_review',handoff)
        self.assertNotIn(private,handoff)
        self.assertNotIn(str(self.runtime),handoff)
        current=reports.read(self.db,self.runtime,run)
        self.assertEqual(current['markdown'],reports.markdown(current['data']))
        (fixtures.ROOT/'evidence'/'wp04_handoff_example.md').write_text(handoff,encoding='utf-8')
        self.detail.append(dict(job=proof['job'],exit_code=proof['exit_code'],qa=qa.view(self.db,run),
                                delivery=current['data']['source']['delivery'],sample=current['data']['source']['handoff']))

    def task_with_private_content(self, private):
        wp01.import_task(self.db,dict(task_id='private-fixture',project_id=self.project,
            operation='inspect',content=private+' '+str(self.runtime)))
        return 'private-fixture'

    def test_e02_unauthorized_and_high_risk(self):
        self.task('denied',approved=False)
        self.assertFalse(self.cli('admission','denied',expected=2)['allowed'])
        self.task('formal','formal-change',approved=False)
        self.assertFalse(wp02.approval(self.db,'formal','grant',self.now,100).get('recorded',False))
        self.assertFalse(self.cli('admission','formal',expected=2)['allowed'])
        self.assertEqual(self.cli('qa-run','not-a-run',expected=2)['status'],'BLOCKED')

    def test_e03_quota_denials(self):
        for name,fee,used in [('reserve','included',99),('unknown','included',None),('fee','extra',10)]:
            self.task(name)
            provider=wp02.MockQuota(['window'],'mock_included',fee,0)
            provider.update({'window':dict(used=used,observed_at=self.now,reset_at=self.now+90)})
            result=wp02.evaluate(self.db,name,provider,self.now,'before')
            self.assertFalse(result['allowed'])
            self.assertEqual(wp02.admission_reason(self.db,name,self.now),'mock_quota_missing_denied_or_stale')
            with self.assertRaises(ValueError):
                self.denied_request(name)
            self.detail.append(dict(case=name,reason=result['reason']))

    def denied_request(self, name):
        plan=wp03.make_plan(self.db,[self.plan_entry(name)],self.now,30)['plan_id']
        wp03.request(self.db,plan,name,'missing',self.now)

    def monitor_change(self, run, mutation):
        faults=[]
        def mutate():
            try:
                with wp01.store() as db:
                    until(lambda:True if wp03.row(db,run)['child_started_at'] else None,5)
                    mutation(db)
            except Exception as exc:
                faults.append(type(exc).__name__)
        thread=threading.Thread(target=mutate,daemon=True)
        thread.start()
        final=self.supervised(run,'long')
        thread.join(6)
        self.assertFalse(faults or thread.is_alive())
        self.assertEqual(power.view(self.db,run)['cleanup'],'released')
        return final

    def test_e04_to_e07_midstage_safety_and_cancel(self):
        def quota(db):
            q=wp02.MockQuota(['window'],'mock_included','included',0)
            q.update({'window':dict(used=99,observed_at=self.now,reset_at=self.now+120)})
            wp02.evaluate(db,'quota',q,int(time.time()),'during')
        for name, change, reason in [
                ('quota',quota,'mock_quota_missing_denied_or_stale'),
                ('power',lambda db:db.execute('UPDATE mock_power SET ac=0'),'ac_disconnected'),
                ('time',lambda db:db.execute('UPDATE mock_power SET deadline=?',(int(time.time()),)),'mock_time_limit'),
                ('cancel',lambda db:wp03.cancel(db,run),'cancel')]:
            self.db.execute('UPDATE mock_power SET ac=1,deadline=?',(int(time.time())+120,))
            run=self.requested(name)
            final=self.monitor_change(run,change)
            self.assertEqual(final['stop_reason'],reason)
            self.assertEqual(self.saved_report(run)['execution']['stop']['job']['active'],0)
            if name=='cancel':
                self.assertEqual(final['cancel_result'],'honored')

    def test_e08_and_mq043_qa_timeout(self):
        worker=self.requested('worker')
        self.assertEqual(self.supervised(worker,'hang',1)['stop_reason'],'worker_timeout')
        child=self.requested('qa')
        state=self.supervised(child,'qa-timeout')
        self.assertEqual((state['stop_reason'],state['child_stage']),('child_timeout',3))
        self.assertEqual(qa.view(self.db,child)['verdict'],'review')
        self.assertEqual(power.view(self.db,child)['cleanup'],'released')
        self.assertGreaterEqual(self.detail[-1]['job']['total'],4)
        self.assertLessEqual(self.detail[-1]['child_to_stop_seconds'],5)
        self.assertEqual(ws.workspace_root(self.runtime,state['workspace_id']).is_dir(),True)

    def test_e09_checkpoint_rollback_and_safe_recovery(self):
        run=self.requested()
        self.assertEqual(self.supervised(run,'uncommitted')['status'],'interrupted')
        self.assertEqual(self.stages(),[(1,1)])
        new=wp03.recover(self.db,run,int(time.time()))
        self.assertEqual(self.supervised(new)['status'],'completed')
        self.assertEqual(self.stages(),[(1,1),(2,2),(3,2)])
        self.assertEqual(qa.view(self.db,new)['verdict'],'passed')
        self.assertEqual(self.saved_report(new)['execution']['generation'],2)
        with self.assertRaises(ValueError):
            wp03.checkpoint(self.db,run,'old',2)

    def test_e10_atomic_claim(self):
        fixtures.WP03Tests.test_mq036_atomic_competing_claims(self)

    def test_e11_unknown_outcome(self):
        fixtures.WP03Tests.test_mq050_unknown_outcome(self)

    def test_e12_qa_failure_retains_workspace(self):
        self.task('a')
        self.task('b')
        plan=wp03.make_plan(self.db,[self.plan_entry('a'),self.plan_entry('b',after=['a'])],self.now,30)['plan_id']
        work_a=ws.create(self.db,'a',self.now,'copy',['fixture.txt'],[])['workspace_id']
        work_b=ws.create(self.db,'b',self.now,'copy',['fixture.txt'],[])['workspace_id']
        run=wp03.request(self.db,plan,'a',work_a,self.now)
        self.source.joinpath('fixture.txt').write_text('source mutation',encoding='utf-8')
        execution=self.supervised(run)
        self.assertEqual(execution['status'],'completed')
        result=qa.view(self.db,run)
        self.assertEqual((result['verdict'],result['exit_code'],result['job_active']),('failed',3,0))
        self.assertEqual(result['cases']['source_unchanged'],'fail')
        saved=self.saved_report(run)
        self.assertEqual(saved['workspace']['status'],'review')
        self.assertTrue(ws.workspace_root(self.runtime,execution['workspace_id']).is_dir())
        self.assertEqual(saved['delivery'],'pending_human_review')
        with self.assertRaisesRegex(ValueError,'prerequisite_incomplete'):
            wp03.request(self.db,plan,'b',work_b,int(time.time()))

    def test_e13_cleanup_failed_or_unknown(self):
        run=self.requested()
        second=self.requested('second')
        with patch.object(power.MockPower,'release',return_value=False):
            self.assertEqual(self.supervised(run)['status'],'completed')
        self.assertEqual(qa.view(self.db,run)['verdict'],'passed')
        data=self.saved_report(run)
        self.assertEqual(data['power']['cleanup'],'failed')
        self.assertIn('power_cleanup_requires_review',data['handoff']['outstanding'])
        self.assertFalse(wp03.supervise(self.db,self.runtime,second)['started'])
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_power_released'").fetchone()[0],0)

    def test_e14_db_failure_and_pending_reconciliation(self):
        run=self.requested()
        native=wp01.record
        def fault(db,kind,*args,**kwargs):
            if kind=='mock_stop_recorded':
                raise sqlite3.OperationalError('fixture stop persistence failure')
            return native(db,kind,*args,**kwargs)
        with patch.object(wp01,'record',fault), self.assertRaises(sqlite3.OperationalError):
            wp03.supervise(self.db,self.runtime,run,'hang',1)
        d=self.saved_report(run)
        self.assertEqual(d['execution']['status'],'review_pending')
        self.assertEqual(d['execution']['stop']['job']['active'],0)
        self.assertEqual(d['power']['cleanup'],'released')
        self.assertTrue(self.cli('reconcile',run)['reconciled'])
        self.assertEqual(reports.read(self.db,self.runtime,run)['status'],'stale')

    def test_e15_atomic_report_and_old_protection(self):
        run=self.requested()
        self.supervised(run)
        first=reports.publish(self.db,self.runtime,run)
        root=reports.report_root(self.runtime,run)
        old=(root/first/'report.json').read_bytes()
        with patch.object(wp01.inspector.WindowsPublisher,'publish',side_effect=OSError('fixture fault')):
            with self.assertRaisesRegex(ValueError,'publication'):
                reports.publish(self.db,self.runtime,run)
        self.assertEqual(reports.read(self.db,self.runtime,run)['generation'],first)
        self.assertEqual((root/first/'report.json').read_bytes(),old)
        self.detail.append(dict(publication_failed=True, prior_generation_retained=True))

    def test_p01_p02_p03_p07_p08_normal_and_acquire_failure(self):
        run=self.requested()
        self.assertEqual(power.view(self.db,run)['cleanup'],'not_required')
        self.assertEqual(power.release(self.db,run,'a',power.MockPower()),'not_required')
        with patch.object(power.MockPower,'acquire',return_value=False):
            self.assertFalse(wp03.supervise(self.db,self.runtime,run)['started'])
        self.assertEqual(power.view(self.db,run),dict(provider='mock',acquisition='failed',cleanup='not_required'))
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_power_released'").fetchone()[0],0)
        good=self.requested('good')
        self.assertEqual(self.supervised(good)['status'],'completed')
        with patch.object(power.MockPower,'release') as release:
            self.assertEqual(power.release(self.db,good,'good',power.MockPower()),'released')
            release.assert_not_called()
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_power_released'").fetchone()[0],1)
        self.assertEqual(self.saved_report(good)['power']['cleanup'],'released')

    def test_p05_unknown_cleanup(self):
        run=self.requested()
        with patch.object(power.MockPower,'release',return_value=None):
            self.supervised(run)
        self.assertEqual(self.saved_report(run)['power']['cleanup'],'unconfirmed')
        self.assertEqual(self.db.execute("SELECT count(*) FROM events WHERE kind='mock_power_released'").fetchone()[0],0)

    def test_p06_cleanup_exception_after_worker_abnormal_exit(self):
        run=self.requested()
        with patch.object(power.MockPower,'release',side_effect=OSError('fixture failure')):
            execution=self.supervised(run,'preinsert')
        self.assertEqual(execution['status'],'interrupted')
        self.assertEqual(self.saved_report(run)['power']['cleanup'],'unconfirmed')
        self.assertEqual(self.detail[0]['exit_code'],41)

    def test_abnormal_supervisor_keeps_lease_pending(self):
        import _winapi
        run=self.requested()
        second=self.requested('second')
        with Job() as harness, wp01.trusted_tool('python',sys.executable) as python:
            handle=harness.start(python,(str(fixtures.ROOT/'tests/test_wp03.py'),'supervisor',
                                         str(self.runtime),run),self.runtime)
            until(lambda:True if wp03.row(self.db,run)['child_started_at'] else None,5)
            before=harness.counts()
            _winapi.TerminateProcess(handle,77)
            code=fixtures.wait_exit(handle,5)
            self.assertEqual(code,77)
            after=harness.wait_empty(5)
        self.assertEqual(after['active'],0)
        self.assertEqual(power.view(self.db,run)['cleanup'],'pending')
        self.assertFalse(wp03.supervise(self.db,self.runtime,second)['started'])
        self.assertEqual(self.saved_report(run)['execution']['status'],'running_unverified')
        self.detail.append(dict(supervisor_exit=code,before=before,after=after,cleanup='pending'))

    def test_p11_nonzero_worker_cleanup(self):
        run=self.requested()
        self.assertEqual(self.supervised(run,'fail')['status'],'failed')
        self.assertEqual(self.saved_report(run)['power']['cleanup'],'released')

    def test_p13_p14_cleanup_write_failures(self):
        for name,persistent in [('transient',False),('persistent',True)]:
            self.db.execute("UPDATE mock_power SET deadline=?",(int(time.time())+120,))
            run=self.requested(name)
            native=wp01.record
            writes=[]
            def fault(db,kind,*args,**kwargs):
                if kind=='mock_power_released' and (persistent or not writes):
                    writes.append(kind)
                    raise sqlite3.OperationalError('fixture failure')
                return native(db,kind,*args,**kwargs)
            provider=power.MockPower()
            with patch.object(wp01,'record',fault):
                with self.assertRaises(sqlite3.OperationalError):
                    wp03.supervise(self.db,self.runtime,run)
                if persistent:
                    with self.assertRaises(sqlite3.OperationalError):
                        power.release(self.db,run,name,provider)
            self.assertEqual(power.view(self.db,run)['cleanup'],'pending')
            self.assertEqual(self.saved_report(run)['power']['cleanup'],'pending')
            if not persistent:
                self.assertEqual(power.release(self.db,run,name,provider),'released')
            self.detail.append(dict(case=name,failed_writes=len(writes),safely_pending=True))

    def test_policy_matrix_and_sqlite_check(self):
        for args,wanted in [((1,'absent',None,30,6,5),None),
                            ((1,'unknown',None,30,6,5),'power_unknown'),
                            ((None,'present',90,30,6,5),'power_unknown'),
                            ((1,'present',None,30,6,5),'power_unknown'),
                            ((0,'present',80,30,6,5),'ac_disconnected'),
                            ((1,'present',29,30,6,5),'battery_low'),
                            ((1,'present',80,30,5,5),'mock_time_limit')]:
            self.assertEqual(power.policy_reason(*args),wanted)
        db=sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript('CREATE TABLE p(id PRIMARY KEY); CREATE TABLE c(x REFERENCES p); INSERT INTO c VALUES(2);')
        self.assertEqual(qa.integrity(db),(True,False))
        db.executescript('CREATE TABLE bad(x CHECK(x>0)); PRAGMA ignore_check_constraints=ON; INSERT INTO bad VALUES(-1); PRAGMA ignore_check_constraints=OFF;')
        self.assertEqual(qa.integrity(db),(False,False))

    def test_p14_database_readonly_during_release(self):
        run=self.requested()
        pending=self.requested('queued')
        def lose_writes():
            self.db.execute('PRAGMA query_only=ON')
            return True
        try:
            with patch.object(power.MockPower,'release',side_effect=lose_writes):
                with self.assertRaises(sqlite3.OperationalError):
                    wp03.supervise(self.db,self.runtime,run)
            with self.assertRaises(sqlite3.OperationalError):
                self.db.execute('UPDATE power_leases SET cleanup=cleanup')
            view=reports.snapshot(self.db,self.runtime,run)
            self.assertEqual(view['power']['cleanup'],'pending')
            self.assertEqual(view['execution']['stop']['job']['active'],0)
        finally:
            self.db.execute('PRAGMA query_only=OFF')
        self.assertFalse(wp03.supervise(self.db,self.runtime,pending)['started'])
        self.detail.append(dict(persistent_write_denial=True,cleanup='pending',job_active=0))

    def test_approved_negative_plan_actual_nonzero_exit(self):
        self.task('negative','test')
        plan=wp03.make_plan(self.db,[self.plan_entry('negative')],self.now,30)['plan_id']
        workspace=ws.create(self.db,'negative',self.now,'copy',['fixture.txt'],[])
        run=wp03.request(self.db,plan,'negative',workspace['workspace_id'],self.now)
        self.assertEqual(self.supervised(run)['status'],'completed')
        result=qa.view(self.db,run)
        self.assertEqual((result['verdict'],result['exit_code'],result['job_active']),('passed',4,0))
        self.assertEqual(result['cases']['outside_workspace_rejected'],'expected_rejection')
        self.detail.append(result)

    def test_transcript_contract(self):
        good=json.dumps(dict(protocol=1,cases=qa.PLAN,mode='normal'))
        self.assertEqual(qa.assess(good,0,0),'passed')
        self.assertEqual(qa.assess(good,4,0,'test'),'passed')
        self.assertEqual(qa.assess(good,4,0,'inspect'),'review')
        for sample,code,active in [(good,3,0),(good,0,1),('bad json',0,0),('{}',0,0),(None,None,0)]:
            self.assertEqual(qa.assess(sample,code,active),'review')
        bad=json.dumps(dict(protocol=1,cases=dict(qa.PLAN,source_unchanged='fail'),mode='normal'))
        self.assertEqual(qa.assess(bad,3,0),'failed')
        self.assertEqual(qa.assess(bad,0,0),'review')

    def test_v1_v3_migration_rollback_and_integrity(self):
        for version in (1,3):
            isolated=fixtures.ROOT/'runtime'/('wp03-migration-'+str(version)+'-'+self.runtime.name[-6:])
            wp03.initialize_runtime(isolated)
            with wp01.store() as db:
                if version==1:
                    for table in ('stage_results','execution_runs','execution_plans','mock_power','workspaces','quota_snapshots','approvals'):
                        db.execute('DROP TABLE '+table)
                    db.execute('PRAGMA user_version=1')
                db.execute("INSERT INTO projects VALUES ('p','Synthetic','fictional','generic','[]','t','t')")
                db.execute("INSERT INTO tasks VALUES ('bad','p','inspect','f',?,'rejected','fixture','t','t')",('1'*64,))
                db.execute("INSERT INTO events VALUES (1,'fixture','p','bad','{}','t')")
            apply=wp02.apply_sql
            def fail(db,filename):
                apply(db,filename)
                if filename=='schema_v4.sql':
                    raise sqlite3.OperationalError('fixture DDL fault')
            with patch.object(wp02,'apply_sql',fail), self.assertRaises(sqlite3.OperationalError):
                wp04.enable(isolated)
            with wp01.store() as db:
                self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],version)
                self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='power_leases'").fetchone())
            self.assertEqual(wp04.enable(isolated),wp04.enable(isolated))
            with wp01.store() as db:
                self.assertEqual(qa.integrity(db),(True,True))
                self.assertEqual(db.execute("SELECT status FROM tasks WHERE task_id='bad'").fetchone()[0],'rejected')
                self.assertEqual(db.execute('SELECT count(*) FROM events').fetchone()[0],1)
        wp01.RUNTIME=self.runtime

    def test_v3_interrupted_run_and_receipt_preserved(self):
        legacy=fixtures.WP03Tests('test_mq040_nonzero_and_normal_cleanup')
        try:
            legacy.setUp()
            run=legacy.requested()
            state=legacy.supervised(run,'preinsert')
            snapshot=dict(state)
            proof=stop_journal.read(legacy.runtime,state)
            events=[tuple(row) for row in legacy.db.execute('SELECT * FROM events')]
            approvals=[tuple(row) for row in legacy.db.execute('SELECT * FROM approvals')]
            self.assertEqual(wp04.enable(legacy.runtime)['schema'],4)
            self.assertEqual(dict(wp03.row(legacy.db,run)),snapshot)
            self.assertEqual(stop_journal.read(legacy.runtime,state),proof)
            self.assertEqual([tuple(row) for row in legacy.db.execute('SELECT * FROM approvals')],approvals)
            self.assertEqual([tuple(row) for row in legacy.db.execute('SELECT * FROM events')],events)
            self.assertEqual(legacy.stages(),[(1,1)])
            self.assertEqual(qa.integrity(legacy.db),(True,True))
            self.detail.append(dict(v3_run_preserved=True, receipt_preserved=True, integrity='ok'))
        finally:
            legacy.doCleanups()

    def test_running_unverified_and_conflict_reports(self):
        run=self.requested()
        self.assertTrue(wp03.claim(self.db,run,'fixture',self.now))
        self.assertEqual(self.saved_report(run)['execution']['status'],'running_unverified')
        terminal=self.requested('terminal')
        self.supervised(terminal)
        _, receipt=stop_journal.path_for(self.runtime,terminal)
        receipt.write_text('{}',encoding='utf-8')
        state=self.saved_report(terminal)['execution']
        self.assertEqual((state['status'],state['stop']['state']),('review_pending','conflict_review'))


if __name__=='__main__':
    own=[name for name in vars(WP04Tests) if name.startswith('test_')]
    suite=unittest.TestSuite(WP04Tests(name) for name in own)
    result=unittest.TextTestRunner(verbosity=2).run(suite)
    (fixtures.ROOT/'evidence'/'wp04_observations.json').write_text(
        json.dumps(RESULTS,ensure_ascii=False,indent=2),encoding='utf-8')
    raise SystemExit(0 if result.wasSuccessful() else 1)
