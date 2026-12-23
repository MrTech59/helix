ALTER TABLE sessions ADD COLUMN worker_node_id TEXT REFERENCES worker_nodes(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN remote_session_id TEXT;
ALTER TABLE sessions ADD COLUMN remote_working_dir TEXT;
ALTER TABLE sessions ADD COLUMN remote_sync_mode TEXT;
ALTER TABLE sessions ADD COLUMN remote_agent_connection_id TEXT;

CREATE INDEX IF NOT EXISTS idx_sessions_worker_node_id ON sessions(worker_node_id);
