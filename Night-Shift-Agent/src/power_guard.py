"""F11 synthetic provider and durable lease state."""
import sqlite3
import wp01


class MockPower:
    """The fixture provider has no operating-system power request handle."""

    def acquire(self):
        return True

    def release(self):
        return True


def policy_reason(ac, battery, percent, minimum, deadline, now):
    if ac not in (0, 1) or battery not in ('absent', 'present'):
        return 'power_unknown'
    if ac != 1:
        return 'ac_disconnected'
    if battery == 'present':
        if type(percent) is not int or not 0 <= percent <= 100:
            return 'power_unknown'
        if percent < minimum:
            return 'battery_low'
    if now >= deadline:
        return 'mock_time_limit'
    return None


def enabled(db):
    return db.execute('PRAGMA user_version').fetchone()[0] == 4


def check(db, run_id, now):
    reading = db.execute(
        'SELECT ac,deadline,battery,percent,minimum FROM mock_power JOIN power_policy USING(singleton)'
    ).fetchone()
    if not reading:
        return 'power_unknown'
    reason = policy_reason(*(reading[k] for k in ('ac','battery','percent','minimum','deadline')), now)
    if reason:
        return reason
    if db.execute("SELECT 1 FROM power_leases WHERE run_id IS NOT ? AND cleanup IN ('pending','failed','unconfirmed')",
                  (run_id,)).fetchone():
        return 'power_cleanup_review_required'
    return None


def view(db, run_id):
    lease = db.execute('SELECT acquisition,cleanup FROM power_leases WHERE run_id=?', (run_id,)).fetchone()
    return {'provider':'mock', **(dict(lease) if lease else dict(acquisition='not_attempted', cleanup='not_required'))}


def acquire(db, run_id, task_id, now, provider):
    with wp01.transaction(db):
        reason = check(db, run_id, now)
        if reason:
            return reason
        db.execute("INSERT INTO power_leases VALUES (?,'pending','pending')", (run_id,))
    try:
        confirmation = provider.acquire()
    except (OSError, RuntimeError):
        confirmation = None
    acquisition, cleanup = {
        True: ('acquired','pending'), False: ('failed','not_required')
    }.get(confirmation if type(confirmation) is bool else None, ('unconfirmed','unconfirmed'))
    with wp01.transaction(db):
        db.execute('UPDATE power_leases SET acquisition=?,cleanup=? WHERE run_id=?', (acquisition,cleanup,run_id))
        wp01.record(db,'mock_power_acquisition',task_id=task_id,run_id=run_id,result=acquisition)
    return None if acquisition == 'acquired' else 'power_acquisition_'+acquisition


def release(db, run_id, task_id, provider):
    """Only the owning supervisor may call this after leaving its process Job."""
    current = view(db, run_id)
    if (current['acquisition'],current['cleanup']) != ('acquired','pending'):
        return current['cleanup']
    try:
        confirmation = provider.release()
    except (OSError, RuntimeError):
        confirmation = None
    result = 'released' if confirmation is True else 'failed' if confirmation is False else 'unconfirmed'
    with wp01.transaction(db):
        changed = db.execute("UPDATE power_leases SET cleanup=? WHERE run_id=? AND cleanup='pending'",
                             (result,run_id)).rowcount
        if changed:
            wp01.record(db, 'mock_power_released' if result=='released' else 'mock_power_cleanup_review',
                        task_id=task_id,run_id=run_id,result=result)
    return view(db,run_id)['cleanup']
