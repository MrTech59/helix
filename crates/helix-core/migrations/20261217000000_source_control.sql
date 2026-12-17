CREATE TABLE IF NOT EXISTS source_control_configs (
    id TEXT PRIMARY KEY NOT NULL,
    provider TEXT NOT NULL,
    host TEXT NOT NULL,
    auth_mode TEXT NOT NULL DEFAULT 'auto',
    token_ref TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(provider, host)
);

CREATE TABLE IF NOT EXISTS project_source_control (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    host TEXT NOT NULL,
    repo_path TEXT NOT NULL,
    issue_scope TEXT NOT NULL,
    default_branch TEXT NOT NULL DEFAULT '',
    auto_detected INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session_source_control_links (
    id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    link_type TEXT NOT NULL,
    provider TEXT NOT NULL,
    host TEXT NOT NULL,
    scope TEXT NOT NULL,
    item_key TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL DEFAULT '',
    link_source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(session_id, link_type, provider, host, scope, item_key)
);

CREATE INDEX IF NOT EXISTS idx_session_sc_links_session
    ON session_source_control_links(session_id);
