"""F09 fixed fictional QA and evidence validation."""
import hashlib
import json
from pathlib import Path

import workspace_guard as workspace
import wp01

PROTOCOL = 1
TOOL = 'approved_python'
MODES = frozenset(('normal', 'long', 'preinsert', 'uncommitted', 'committed', 'qa-timeout'))
EXPECTED_EXIT = {'inspect': 0, 'test': 4}
COMMAND = '<APPROVED_PYTHON> -I -B <MVP>/src/wp03.py --internal-stage <FIXTURE> <RUN> <WORKER> 3 <PERMIT>'
PLAN = {'workspace_present': 'pass', 'outside_workspace_rejected': 'expected_rejection',
        'source_unchanged': 'pass', 'database_integrity': 'pass', 'foreign_keys': 'pass'}
SUMMARY_FIELDS = {'protocol', 'cases', 'mode'}


def integrity(db):
    return (tuple(r[0] for r in db.execute('PRAGMA integrity_check')) == ('ok',),
            db.execute('PRAGMA foreign_key_check').fetchone() is None)


def source_unchanged(source, manifest):
    try:
        with wp01.inspector.WindowsPublisher().directory(wp01.checked(source)):
            return all(workspace.file_object(source/workspace.relative_name(name)) == entry
                       for name, entry in manifest['source_files'].items())
    except (OSError, ValueError, KeyError, TypeError):
        return False


def unique_fields(pairs):
    fields = {}
    for key, value in pairs:
        if key in fields:
            raise ValueError('duplicate evidence field')
        fields[key] = value
    return fields


def decode(transcript):
    try:
        return json.loads(transcript, object_pairs_hook=unique_fields)
    except (ValueError, TypeError, RecursionError):
        return None


def execution_binding(db, run_id):
    """Resolve the approved mode and owner from a committed and consumed stage permit."""
    run = db.execute(
        'SELECT r.task_id,r.run_id,r.generation,r.worker_id,t.operation FROM execution_runs r'
        ' JOIN tasks t USING(task_id) WHERE r.run_id=?', (run_id,)
    ).fetchone()
    if not run or run['operation'] not in EXPECTED_EXIT or not run['worker_id']:
        return None
    permissions = {}
    consumed = []
    for event in db.execute(
        "SELECT kind,details FROM events WHERE task_id=? AND kind IN ('mock_launch_permitted','mock_launch_consumed')"
        ' ORDER BY event_id', (run['task_id'],)
    ):
        detail = decode(event['details'])
        if not isinstance(detail, dict) or detail.get('run_id') != run_id or detail.get('stage') != 3:
            continue
        permit = detail.get('permit')
        if not isinstance(permit, str):
            continue
        if event['kind'] == 'mock_launch_permitted':
            mode = detail.get('qa_mode')
            if (type(mode) is str and mode in MODES and detail.get('qa_tool') == TOOL
                    and detail.get('generation') == run['generation'] and detail.get('worker') == run['worker_id']):
                permissions[permit] = mode
        elif permit in permissions:
            consumed.append((permit, permissions[permit]))
    if len(consumed) != 1:
        return None
    permit, mode = consumed[0]
    return {**dict(run), 'permit': permit, 'mode': mode, 'tool': TOOL}


def execute_stage(db, run_id, mode, permit):
    binding = execution_binding(db, run_id)
    if not binding or (mode, permit) != (binding['mode'], binding['permit']):
        raise ValueError('QA execution binding unavailable')
    item = db.execute(
        'SELECT w.workspace_id,w.manifest,p.path FROM execution_runs r JOIN workspaces w USING(workspace_id)'
        ' JOIN projects p ON p.project_id=w.source_project WHERE r.run_id=?', (run_id,)
    ).fetchone()
    manifest = json.loads(item['manifest'])
    target = workspace.workspace_root(wp01.RUNTIME, item['workspace_id'])
    present = workspace.tree(target) == manifest['tree']
    try:
        workspace.workspace_root(wp01.RUNTIME, '../outside')
    except (OSError, ValueError):
        rejected = True
    else:
        rejected = False
    same = source_unchanged(Path(item['path']), manifest)
    healthy, references = integrity(db)
    cases = dict(workspace_present='pass' if present else 'fail',
                 outside_workspace_rejected='expected_rejection' if rejected else 'fail',
                 source_unchanged='pass' if same else 'fail',
                 database_integrity='pass' if healthy else 'fail',
                 foreign_keys='pass' if references else 'fail')
    transcript = json.dumps({'protocol': PROTOCOL, 'cases': cases, 'mode': mode, 'binding': binding}, sort_keys=True)
    with wp01.transaction(db):
        db.execute("INSERT INTO qa_results VALUES (?,?,?,NULL,NULL,'pending')", (run_id, PROTOCOL, transcript))
    return EXPECTED_EXIT[binding['operation']] if cases == PLAN else 3


def assess_summary(result, code, job_active, operation):
    if type(job_active) is not int or job_active != 0 or type(code) is not int:
        return 'review', 'qa_process_stop_unverified'
    if (not isinstance(result, dict) or not SUMMARY_FIELDS <= result.keys()
            or type(result['protocol']) is not int or result['protocol'] != PROTOCOL
            or type(result['mode']) is not str or result['mode'] not in MODES):
        return 'review', 'invalid_qa_command_or_protocol'
    cases = result['cases']
    if (not isinstance(cases, dict) or set(cases) != set(PLAN)
            or any(type(value) is not str or value not in {'pass', 'expected_rejection', 'fail'}
                   for value in cases.values())):
        return 'review', 'invalid_qa_summary'
    expected = EXPECTED_EXIT.get(operation)
    if code == expected and cases == PLAN:
        return 'passed', 'qa_contract_met'
    if expected is not None and code == 3 and cases != PLAN:
        return 'failed', 'qa_test_failed'
    return 'review', 'qa_exit_summary_conflict'


def assess(transcript, code, job_active, operation='inspect'):
    """Score a standalone summary. A score alone is not admissible execution evidence."""
    result = decode(transcript)
    if not isinstance(result, dict) or set(result) != SUMMARY_FIELDS:
        return 'review'
    return assess_summary(result, code, job_active, operation)[0]


def assess_bound(db, run_id, row, code, job_active):
    result = decode(row['transcript'])
    if (not isinstance(result, dict) or set(result) != (SUMMARY_FIELDS | {'binding'})
            or row['protocol'] != PROTOCOL):
        return 'review', 'qa_execution_evidence_incomplete'
    binding = execution_binding(db, run_id)
    if (not binding or result['mode'] != binding['mode']
            or json.dumps(result['binding'], sort_keys=True) != json.dumps(binding, sort_keys=True)):
        return 'review', 'qa_execution_binding_mismatch'
    return assess_summary(result, code, job_active, binding['operation'])


def evidence_digest(transcript):
    return hashlib.sha256(transcript.encode('utf-8')).hexdigest()


def record_exit(db, run_id, code, job_active):
    with wp01.transaction(db):
        item = db.execute(
            'SELECT q.*,t.task_id FROM qa_results q JOIN execution_runs r USING(run_id)'
            ' JOIN tasks t ON t.task_id=r.task_id WHERE run_id=?', (run_id,)
        ).fetchone()
        if not item or item['verdict'] != 'pending':
            return
        verdict, reason = assess_bound(db, run_id, item, code, job_active)
        observed_code = code if type(code) is int else None
        observed_active = job_active if type(job_active) is int else None
        db.execute('UPDATE qa_results SET exit_code=?,job_active=?,verdict=? WHERE run_id=?',
                   (observed_code, observed_active, verdict, run_id))
        wp01.record(db, 'mock_qa_recorded', task_id=item['task_id'], run_id=run_id, protocol=PROTOCOL,
                    verdict=verdict, exit_code=observed_code, job_active=observed_active, reason=reason,
                    transcript_sha256=evidence_digest(item['transcript']))


def matching_decision(db, run, row, verdict, reason):
    expected = dict(run_id=run['run_id'], protocol=PROTOCOL, verdict=verdict, exit_code=row['exit_code'],
                    job_active=row['job_active'], reason=reason,
                    transcript_sha256=evidence_digest(row['transcript']))
    for event in db.execute(
        "SELECT details FROM events WHERE task_id=? AND kind='mock_qa_recorded' ORDER BY event_id DESC",
        (run['task_id'],)
    ):
        detail = decode(event['details'])
        if isinstance(detail, dict) and detail.get('run_id') == run['run_id']:
            return detail == expected
    return False


def preserve_workspace(db, run_id):
    with wp01.transaction(db):
        if view(db, run_id)['verdict'] != 'passed':
            db.execute("""UPDATE workspaces SET status='review' WHERE status='ready'
                       AND workspace_id=(SELECT workspace_id FROM execution_runs WHERE run_id=?)""", (run_id,))


def view(db, run_id):
    run = db.execute('SELECT run_id,task_id,child_stage,status FROM execution_runs WHERE run_id=?', (run_id,)).fetchone()
    stored = db.execute('SELECT * FROM qa_results WHERE run_id=?', (run_id,)).fetchone()
    if not stored:
        if run and run['child_stage'] == 3:
            return {'verdict': 'pending' if run['status'] == 'running' else 'review',
                    'reason': 'qa_transcript_unavailable'}
        return {'verdict': 'not_verified'}
    result = dict(exit_code=stored['exit_code'], job_active=stored['job_active'])
    verdict, reason = assess_bound(db, run_id, stored, stored['exit_code'], stored['job_active'])
    if stored['verdict'] == 'pending' and run['status'] == 'running':
        return dict(result, verdict='pending', reason='qa_exit_pending')
    if verdict != stored['verdict'] or not matching_decision(db, run, stored, verdict, reason):
        result['recorded_verdict'] = stored['verdict']
        verdict, reason = 'review', 'qa_stored_evidence_unconfirmed'
    result.update(verdict=verdict, reason=reason)
    if verdict in ('passed', 'failed'):
        transcript = decode(stored['transcript'])
        result.update(command=COMMAND+' '+transcript['mode'], cases=transcript['cases'])
    return result
