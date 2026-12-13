-- Allow standalone sessions not belonging to any project (project_id IS NULL)
PRAGMA foreign_keys = OFF;

CREATE TABLE sessions_new (
    id TEXT PRIMARY KEY,
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    agent_connection_id TEXT REFERENCES agent_connections(id) ON DELETE SET NULL,
    acp_session_id TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO sessions_new (id, project_id, title, agent_connection_id, acp_session_id, created_at, updated_at)
SELECT id, project_id, title, agent_connection_id, acp_session_id, created_at, updated_at FROM sessions;

DROP TABLE sessions;

ALTER TABLE sessions_new RENAME TO sessions;

PRAGMA foreign_keys = ON;
