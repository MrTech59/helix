CREATE TABLE IF NOT EXISTS worker_nodes (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'remote_helix',
    url TEXT NOT NULL DEFAULT '',
    auth_token_ciphertext BLOB,
    auth_token_nonce BLOB,
    device_id TEXT,
    os TEXT,
    arch TEXT,
    version TEXT,
    labels_json TEXT NOT NULL DEFAULT '[]',
    default_agent_connection_id TEXT,
    config_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_seen_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_node_mappings (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    node_id TEXT NOT NULL REFERENCES worker_nodes(id) ON DELETE CASCADE,
    remote_working_dir TEXT NOT NULL,
    sync_strategy TEXT NOT NULL DEFAULT 'git_remote',
    remote_agent_connection_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, node_id)
);

ALTER TABLE teamwork_tasks ADD COLUMN target_node_id TEXT;
ALTER TABLE teamwork_tasks ADD COLUMN remote_task_id TEXT;
ALTER TABLE teamwork_tasks ADD COLUMN resolved_os TEXT;
