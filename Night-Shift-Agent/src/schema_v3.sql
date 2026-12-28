CREATE TABLE execution_plans (
 plan_id TEXT PRIMARY KEY NOT NULL, candidate_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE mock_power (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 ac INTEGER NOT NULL CHECK(ac IN (0,1)),
 deadline INTEGER NOT NULL
);
CREATE TABLE execution_runs (
 run_id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL REFERENCES tasks(task_id),
 workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id),
 plan_id TEXT NOT NULL REFERENCES execution_plans(plan_id),
 generation INTEGER NOT NULL CHECK(generation IN (1,2)),
 status TEXT NOT NULL CHECK(status IN ('requested','running','completed','failed','interrupted','cancelled','blocked','review')),
 worker_id TEXT,
 heartbeat_at REAL,
 worker_completed_at INTEGER,
 child_stage INTEGER NOT NULL DEFAULT 0 CHECK(child_stage BETWEEN 0 AND 3),
 child_started_at REAL,
 cancel_at INTEGER,
 cancel_result TEXT NOT NULL DEFAULT 'none' CHECK(cancel_result IN ('none','pending','honored','too_late','unconfirmed')),
 stop_reason TEXT,
 stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1)),
 cleanup TEXT NOT NULL DEFAULT 'not_applicable' CHECK(cleanup IN ('not_applicable','retained','unconfirmed')),
 UNIQUE(task_id,generation)
);
CREATE UNIQUE INDEX execution_live_task ON execution_runs(task_id) WHERE status IN ('requested','running');
CREATE TABLE stage_results (
 task_id TEXT NOT NULL REFERENCES tasks(task_id),
 stage INTEGER NOT NULL CHECK(stage BETWEEN 1 AND 3),
 generation INTEGER NOT NULL CHECK(generation IN (1,2)),
 payload TEXT NOT NULL,
 PRIMARY KEY(task_id,stage),
 FOREIGN KEY(task_id,generation) REFERENCES execution_runs(task_id,generation)
);
PRAGMA user_version=3;
