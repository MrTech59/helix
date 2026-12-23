ALTER TABLE teamwork_runs ADD COLUMN worker_node_id TEXT REFERENCES worker_nodes(id) ON DELETE SET NULL;
ALTER TABLE teamwork_runs ADD COLUMN remote_run_id TEXT;
ALTER TABLE teamwork_runs ADD COLUMN remote_session_id TEXT;

CREATE INDEX IF NOT EXISTS idx_teamwork_runs_remote_run_id ON teamwork_runs(remote_run_id);
