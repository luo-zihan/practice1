"""WP04 CLI for explicitly selected fictional fixture runtimes."""
import time

import power_guard
import qa_runner
import report_generator
import wp01
import wp02
import wp03

COMMANDS={'wp04-enable','qa-run','qa-status','power-status','report','report-status','handoff'}


def enable(runtime):
    wp03.approved_runtime(runtime)
    if wp01.RUNTIME != runtime:
        raise ValueError('isolate the fixture before enabling WP04')
    with wp01.store() as db:
        version=db.execute('PRAGMA user_version').fetchone()[0]
        if version!=4:
            with wp01.transaction(db):
                version=db.execute('PRAGMA user_version').fetchone()[0]
                if version==1:
                    wp02.apply_sql(db,'schema_v2.sql')
                    version=2
                if version==2:
                    wp02.apply_sql(db,'schema_v3.sql')
                    version=3
                if version==3:
                    if db.execute("SELECT 1 FROM execution_runs WHERE status IN ('requested','running')").fetchone():
                        raise ValueError('fixture has an active run')
                    wp02.apply_sql(db,'schema_v4.sql')
                elif version!=4:
                    raise ValueError('unsupported schema version')
    return {'schema':4,'fixture':True}


def main(argv):
    command=argv[0]
    parser=wp01.PrivateParser(prog=command,description='WP04 fictional engineering QA and handoff')
    if command!='wp04-enable':
        parser.add_argument('run_id')
    args=parser.parse_args(argv[1:])
    runtime=wp03.approved_runtime(wp01.RUNTIME)
    if command=='wp04-enable':
        wp01.print_json(enable(runtime))
        return 0
    with wp01.store() as db:
        if not power_guard.enabled(db):
            raise ValueError('WP04 fixture required')
        run_id=args.run_id
        wp03.row(db,run_id)
        if command=='qa-run':
            wp03.supervise(db,runtime,run_id)
            value=qa_runner.view(db,run_id)
        elif command=='qa-status':
            value=qa_runner.view(db,run_id)
        elif command=='power-status':
            value=power_guard.view(db,run_id)
            value["policy_reason"]=power_guard.check(db,run_id,int(time.time()))
        elif command=='report':
            value={'generation':report_generator.publish(db,runtime,run_id)}
        else:
            value=report_generator.read(db,runtime,run_id)
            if command=='handoff' and value['status']=='current':
                print(value['markdown'],end='')
                return 0
            value={k:v for k,v in value.items() if k not in ('data','markdown')}
        wp01.print_json(value)
        return 2 if (command=='qa-run' and value['verdict']!='passed') or (
            command=='handoff' and value['status']!='current') else 0
