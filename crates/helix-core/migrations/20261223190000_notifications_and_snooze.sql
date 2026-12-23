-- Phase 2 (#24 + #15): Persistent notifications inbox, notify_user MCP, and session snooze

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NULL REFERENCES projects(id) ON DELETE SET NULL,
    session_id TEXT NULL REFERENCES sessions(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'notify_user',
    urgency TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    action_payload_json TEXT NULL,
    read_at DATETIME NULL,
    dismissed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notifications_created_at
    ON notifications (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_urgency_dismissed
    ON notifications (urgency, dismissed_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_project_session
    ON notifications (project_id, session_id);

ALTER TABLE sessions ADD COLUMN snoozed_until DATETIME NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_snoozed_until
    ON sessions (snoozed_until);
