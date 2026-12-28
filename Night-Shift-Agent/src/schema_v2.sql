CREATE TABLE approvals (
 approval_id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL REFERENCES tasks(task_id),
 decision TEXT NOT NULL CHECK(decision IN ('grant','deny','revoke')),
 scope_sha256 TEXT NOT NULL CHECK(length(scope_sha256)=64),
 actor TEXT NOT NULL CHECK(actor='local_cli'),
 risk TEXT NOT NULL CHECK(risk IN ('L1','L2','L3','L4')),
 issued_at INTEGER NOT NULL,
 expires_at INTEGER,
 CHECK((decision='grant')=(expires_at IS NOT NULL)),
 CHECK(expires_at IS NULL OR expires_at>issued_at)
);
CREATE INDEX approvals_task ON approvals(task_id);
CREATE TABLE quota_snapshots (
 snapshot_id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL REFERENCES tasks(task_id),
 provider TEXT NOT NULL CHECK(provider IN ('mock','real')),
 phase TEXT NOT NULL CHECK(phase IN ('before','during')),
 evaluated_at INTEGER NOT NULL,
 allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
 evidence TEXT NOT NULL
);
CREATE TABLE workspaces (
 workspace_id TEXT PRIMARY KEY NOT NULL,
 task_id TEXT NOT NULL REFERENCES tasks(task_id),
 source_project TEXT NOT NULL REFERENCES projects(project_id),
 kind TEXT NOT NULL CHECK(kind IN ('copy','git')),
 status TEXT NOT NULL CHECK(status IN ('creating','ready','review','failed','cleaning','removed')),
 manifest TEXT NOT NULL,
 created_at TEXT NOT NULL
);
PRAGMA user_version=2;
