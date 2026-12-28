CREATE TABLE qa_results (
 run_id TEXT PRIMARY KEY REFERENCES execution_runs(run_id),
 protocol INTEGER NOT NULL CHECK(protocol=1),
 transcript TEXT NOT NULL,
 exit_code INTEGER,
 job_active INTEGER,
 verdict TEXT NOT NULL CHECK(verdict IN ('pending','passed','failed','review'))
);
CREATE TABLE power_policy (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 battery TEXT NOT NULL CHECK(battery IN ('absent','present','unknown')),
 percent INTEGER CHECK(percent BETWEEN 0 AND 100),
 minimum INTEGER NOT NULL CHECK(minimum BETWEEN 0 AND 100)
);
CREATE TABLE power_leases (
 run_id TEXT PRIMARY KEY REFERENCES execution_runs(run_id),
 acquisition TEXT NOT NULL CHECK(acquisition IN ('pending','acquired','failed','unconfirmed')),
 cleanup TEXT NOT NULL CHECK(cleanup IN ('not_required','pending','released','failed','unconfirmed'))
);
CREATE TABLE reports (
 generation TEXT PRIMARY KEY,
 run_id TEXT NOT NULL REFERENCES execution_runs(run_id),
 source_sha256 TEXT NOT NULL CHECK(length(source_sha256)=64)
);
PRAGMA user_version=4;
