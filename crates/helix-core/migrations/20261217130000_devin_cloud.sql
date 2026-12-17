CREATE TABLE IF NOT EXISTS project_devin_config (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    org_id TEXT NOT NULL DEFAULT '',
    repos_json TEXT NOT NULL DEFAULT '[]',
    playbook_id TEXT NOT NULL DEFAULT '',
    playbook_title TEXT NOT NULL DEFAULT '',
    snapshot_id TEXT NOT NULL DEFAULT '',
    snapshot_name TEXT NOT NULL DEFAULT '',
    max_acu_limit INTEGER,
    tags_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);
