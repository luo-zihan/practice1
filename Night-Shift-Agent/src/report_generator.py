"""F12 privacy-minimized snapshot and atomic per-run report generations."""
from contextlib import ExitStack
import hashlib
import json
import re
from uuid import uuid4

import power_guard
import qa_runner
import stop_journal
import wp01
import wp02
import wp03

HEX = re.compile(r'[a-f0-9]{32}\Z')
TOKEN = re.compile(r'[a-z][a-z0-9_]{0,79}\Z')
FILES = ('report.json','report.md','manifest.json')


def digest(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def identifier(value):
    return digest(value)[:32]


def encode(value):
    return json.dumps(value,ensure_ascii=False,indent=2,sort_keys=True)+'\n'


def token(value):
    return value if isinstance(value,str) and TOKEN.fullmatch(value) else None


def stop_evidence(db, runtime, run, terminal, manual_review, cancelled_before_start):
    """Separate a Job observation from formal confirmation in the control database."""
    database_confirmed = run['stopped'] == 1
    stop = dict(state='no_receipt', evidence_id=None, confirmed=None, reason=token(run['stop_reason']),
                database_confirmed=database_confirmed, receipt_status='missing',
                receipt_observation=None, reconciliation='unavailable')
    superseded = db.execute('SELECT 1 FROM execution_runs WHERE task_id=? AND generation>?',
                            (run['task_id'], run['generation'])).fetchone() is not None
    try:
        proof = stop_journal.read(runtime, run)
    except (ValueError, OSError, TypeError):
        return dict(stop, state='conflict_review', receipt_status='invalid', reason=None,
                    reconciliation='manual_review')
    if not proof:
        if cancelled_before_start and run['worker_id'] is None and database_confirmed and (
                run['status'], run['stop_reason'], run['cancel_result']) == ('cancelled', 'cancel', 'honored'):
            return dict(stop, state='not_started', reconciliation='not_required')
        if database_confirmed:
            return dict(stop, state='conflict_review', reason=None, reconciliation='manual_review')
        return stop

    observation = dict(job=proof['job'], exit_code=proof['exit_code'],
                       reason=token(proof['reason']), detected_ns=proof['detected_ns'])
    stop.update(evidence_id=proof['event_id'], receipt_status='superseded' if superseded else 'applicable',
                receipt_observation=observation)
    cancel_snapshot_matches = (
        proof['cancel_at'] is None and proof['cancel_result'] == 'none'
        or proof['cancel_at'] is not None and proof['cancel_at'] == run['cancel_at'] and proof['cancel_result'] == 'pending'
    )
    if superseded or not cancel_snapshot_matches:
        return dict(stop, state='conflict_review', reason=None, reconciliation='manual_review')
    if (run['status'] == 'running' and not database_confirmed and terminal is None
            and run['stop_reason'] is None and run['cleanup'] == 'not_applicable'
            and run['cancel_result'] in ('none', 'pending')):
        return dict(stop, state='review_pending', reason=observation['reason'], job=proof['job'],
                    exit_code=proof['exit_code'], reconciliation='pending')

    expected_reason, cancel_result = wp03.cancellation_outcome(run, proof['reason'], proof['detected_ns'], True)
    stage_count = db.execute('SELECT count(*) FROM stage_results WHERE task_id=?', (run['task_id'],)).fetchone()[0]
    expected_status = wp03.stop_terminal_status(True, expected_reason, stage_count, proof['exit_code'])
    reported_status = 'review' if manual_review and expected_status == 'interrupted' else expected_status
    consistent = (database_confirmed and terminal and terminal.get('status') == expected_status
                  and run['status'] == reported_status and run['cleanup'] == 'retained'
                  and terminal.get('stop_event_id') == proof['event_id']
                  and terminal.get('job') == proof['job'] and terminal.get('exit_code') == proof['exit_code']
                  and terminal.get('detected_ns') == proof['detected_ns']
                  and terminal.get('observed_reason') == proof['reason']
                  and terminal.get('reason') == run['stop_reason'] == expected_reason
                  and terminal.get('cancel_result') == run['cancel_result'] == cancel_result
                  and type(terminal.get('reconciled')) is bool)
    if not consistent:
        return dict(stop, state='conflict_review', reason=None, reconciliation='manual_review')
    return dict(stop, state='confirmed', confirmed=True, reason=observation['reason'], job=proof['job'],
                exit_code=proof['exit_code'], reconciliation='reconciled' if terminal['reconciled'] else 'recorded')


def snapshot(db, runtime, run_id):
    if not HEX.fullmatch(run_id):
        raise ValueError('invalid run identity')
    run=wp03.row(db,run_id)
    task=db.execute('SELECT project_id,operation,status FROM tasks WHERE task_id=?',(run['task_id'],)).fetchone()
    plan=wp03.plan_item(db,run['plan_id'],run['task_id'])
    workspace=db.execute('SELECT kind,status FROM workspaces WHERE workspace_id=?',(run['workspace_id'],)).fetchone()
    approval=wp02.latest(db,run['task_id'])
    stages=[dict(r) for r in db.execute(
        'SELECT stage,generation FROM stage_results WHERE task_id=? AND generation<=? ORDER BY stage',
        (run['task_id'],run['generation']))]
    events=[]
    terminal=None
    manual_review=False
    cancelled_before_start=False
    for entry in db.execute('SELECT event_id,kind,details FROM events WHERE task_id=? ORDER BY event_id',(run['task_id'],)):
        details=json.loads(entry['details'])
        if details.get('run_id') == run_id:
            events.append(dict(event_id=entry['event_id'],kind=token(entry['kind'])))
            if entry['kind']=='mock_stop_recorded':
                terminal=details
                manual_review=False
            elif entry['kind']=='mock_manual_review' and details.get('reason')=='unknown_external_outcome':
                manual_review=True
            elif entry['kind']=='mock_cancel_requested' and details.get('result')=='honored':
                cancelled_before_start=True
    stop=stop_evidence(db,runtime,run,terminal,manual_review,cancelled_before_start)
    status=run['status']
    if stop['state'] in ('conflict_review','review_pending'):
        status='review_pending'
    elif status=='running':
        status='running_unverified'
    cancel_result=run['cancel_result']
    if stop['confirmed'] is not True and stop['state']!='not_started' and cancel_result in ('honored','too_late'):
        cancel_result='unconfirmed'
    qa=qa_runner.view(db,run_id)
    power=power_guard.view(db,run_id)
    blockers=[]
    if status!='completed':
        blockers.append('execution_pending_or_unsuccessful')
    if qa['verdict']!='passed':
        blockers.append('qa_pending_or_unsuccessful')
    if power['cleanup']!='released':
        blockers.append('power_cleanup_requires_review')
    if stop['state']!='confirmed':
        blockers.append('stop_evidence_requires_review')
    return {
        'version':1,'project_id':identifier(task['project_id']),'task_id':identifier(run['task_id']),
        'task_source':'local_inbox','operation':token(task['operation']),'inbox_status':token(task['status']),
        'plan':{'id':run['plan_id'],'priority':plan['priority'],'seconds':plan['seconds'],'earliest':plan['earliest'],
                'after':[identifier(key) for key in plan['after']]},
        'approval':None if approval is None else {'decision':token(approval['decision']),
                     'risk':approval['risk'] if approval['risk'] in ('L1','L2','L3','L4') else None,
                     'expires_at':approval['expires_at']},
        'quota':quota_view(db,run['task_id']),
        'workspace':{**dict(workspace),'artifact_ref':'workspace:'+run['workspace_id'],
                     'stage_evidence':stages,
                     'diff':'matches_prepared_workspace' if qa.get('cases',{}).get('workspace_present')=='pass' else 'not_verified'},
        'execution':{'run_id':run_id,'generation':run['generation'],
                     'status':status,'storage_status':run['status'],
                     'cancel_result':cancel_result,'recorded_cancel_result':run['cancel_result'],'cleanup':run['cleanup'],
                     'recorded_stop_reason':token(run['stop_reason']), 'stop':stop},
        'qa':qa,'power':power,'events':events,
        'source_integrity':qa.get('cases',{}).get('source_unchanged','not_verified'),
        'formal_qa':'pending_independent_review','delivery':'pending_human_review',
        'handoff':{'completed_stages':stages,'outstanding':blockers,'review_required':True,
                   'next_action':'Review the recorded evidence before approving any integration.',
                   'limitations':['fictional_local_work','mock_quota_and_power','real_os_power_not_verified',
                                  'workflow_and_product_qa_pending']}
    }


def quota_view(db, task_id):
    row=db.execute('SELECT provider,allowed,evidence FROM quota_snapshots WHERE task_id=? ORDER BY rowid DESC LIMIT 1',
                   (task_id,)).fetchone()
    if not row:
        return {'status':'unknown'}
    return {'provider':token(row['provider']),'allowed':bool(row['allowed']),
            'reason':token(json.loads(row['evidence']).get('reason')),'fee_mode':'mock_included_required'}


def markdown(data):
    sections=['# Night Shift Agent handoff', '', 'Report generation: '+data['generation'], '']
    for name,value in sorted(data['source'].items()):
        sections.extend(('## '+name,'','```json',encode(value).rstrip(),'```',''))
    return '\n'.join(sections)


def report_root(runtime, run_id):
    return runtime/'wp04-reports'/run_id


def publish(db, runtime, run_id):
    api=wp01.inspector.WindowsPublisher()
    generation=uuid4().hex
    root=report_root(runtime,run_id)
    try:
        with wp01.transaction(db), ExitStack() as stack:
            source=snapshot(db,runtime,run_id)
            source_hash=digest(encode(source))
            data={'generation':generation,'source':source,'source_sha256':source_hash}
            contents={'report.json':encode(data),'report.md':markdown(data)}
            contents['manifest.json']=encode({'generation':generation,
                                               'sha256':{name:digest(value) for name,value in contents.items()}})
            if any(wp01.inspector.scrub(content)!=content for content in contents.values()):
                raise ValueError('report privacy check failed')
            stack.enter_context(api.directory(runtime))
            for directory in (root.parent,root,root/generation):
                wp01.checked(directory,missing=True).mkdir(exist_ok=directory!=root/generation)
                stack.enter_context(api.directory(directory))
            staged=root/generation
            for name,value in contents.items():
                api.write_new(staged/name,value)
                stack.enter_context(api.hold(staged/name,0x80000000,1,3))
                if (staged/name).read_bytes()!=value.encode('utf-8'):
                    raise OSError('report verification failed')
            db.execute('INSERT INTO reports VALUES (?,?,?)',(generation,run_id,source_hash))
    except (OSError,ValueError):
        raise ValueError('report generation failed') from None
    # Pointers and database state are checked under the same writer ordering as
    # generation registration. An interrupted publication leaves an orphan.
    try:
        with wp01.transaction(db), api.directory(runtime), api.directory(root.parent), api.directory(root), api.directory(root/generation):
            if digest(encode(snapshot(db,runtime,run_id)))!=source_hash:
                raise ValueError('report source changed during publication')
            current=wp01.checked(root/'current.json',missing=True)
            if current.exists() and (not current.is_file() or current.stat().st_nlink!=1):
                raise ValueError('unsafe current pointer')
            api.publish(root/generation/'.current.pending',current,encode({'generation':generation}).encode('utf-8'))
    except (OSError,ValueError):
        raise ValueError('report publication failed') from None
    return generation


def read(db,runtime,run_id):
    wp03.row(db,run_id)
    if not HEX.fullmatch(run_id):
        raise ValueError('invalid run identity')
    api=wp01.inspector.WindowsPublisher()
    root=report_root(runtime,run_id)
    if not root.is_dir() or not (root/'current.json').exists():
        return {'status':'not_published'}
    try:
        with wp01.transaction(db), ExitStack() as stack:
            for path in (runtime,root.parent,root):
                stack.enter_context(api.directory(wp01.checked(path)))
            stack.enter_context(api.hold(root/'current.json',0x80000000,1,3))
            generation=json.loads((root/'current.json').read_bytes())['generation']
            if not isinstance(generation,str) or not HEX.fullmatch(generation):
                raise ValueError('invalid report generation')
            staged=wp01.checked(root/generation)
            stack.enter_context(api.directory(staged))
            for name in FILES:
                stack.enter_context(api.hold(staged/name,0x80000000,1,3))
            contents={name:(staged/name).read_bytes() for name in FILES}
            manifest=json.loads(contents['manifest.json'])
            data=json.loads(contents['report.json'])
            registered=db.execute('SELECT source_sha256 FROM reports WHERE run_id=? AND generation=?',
                                  (run_id,generation)).fetchone()
            source_hash=digest(encode(data['source']))
            if (not registered or data['generation']!=generation or manifest['generation']!=generation
                    or not registered[0]==source_hash==data['source_sha256']
                    or manifest['sha256']!={name:hashlib.sha256(contents[name]).hexdigest() for name in FILES[:2]}
                    or markdown(data).encode('utf-8')!=contents['report.md']):
                raise ValueError('inconsistent report')
            latest=digest(encode(snapshot(db,runtime,run_id)))==source_hash
            return dict(status='current' if latest else 'stale',generation=generation,data=data,
                        markdown=contents['report.md'].decode('utf-8'))
    except (OSError,ValueError,KeyError,TypeError):
        return {'status':'report_review_required'}
