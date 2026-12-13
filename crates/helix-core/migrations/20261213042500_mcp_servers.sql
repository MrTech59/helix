CREATE TABLE IF NOT EXISTS mcp_servers (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    transport TEXT NOT NULL DEFAULT 'stdio',
    config TEXT NOT NULL DEFAULT '{}',
    enabled_by_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

ALTER TABLE projects ADD COLUMN enabled_mcp_server_ids TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sessions ADD COLUMN enabled_mcp_server_ids TEXT;
