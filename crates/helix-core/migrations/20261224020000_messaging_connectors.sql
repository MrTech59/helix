-- Phase 1 (#40): Messaging Connectors Framework, pairing/allowlist, thread bindings, message links, and audit events.

CREATE TABLE IF NOT EXISTS messaging_connectors (
    id TEXT PRIMARY KEY NOT NULL,
    platform TEXT NOT NULL,
    name TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT 1,
    token_secret_id TEXT NULL REFERENCES secrets(id) ON DELETE SET NULL,
    default_project_id TEXT NULL REFERENCES projects(id) ON DELETE SET NULL,
    default_agent_connection_id TEXT NULL REFERENCES agent_connections(id) ON DELETE SET NULL,
    permission_policy TEXT NOT NULL DEFAULT 'interactive',
    forward_all_notifications BOOLEAN NOT NULL DEFAULT 0,
    mirror_desktop_updates BOOLEAN NOT NULL DEFAULT 1,
    config_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messaging_connectors_platform_enabled
    ON messaging_connectors (platform, enabled);

CREATE TABLE IF NOT EXISTS connector_allowed_senders (
    id TEXT PRIMARY KEY NOT NULL,
    connector_id TEXT NOT NULL REFERENCES messaging_connectors(id) ON DELETE CASCADE,
    platform_user_id TEXT NOT NULL,
    platform_username TEXT NULL,
    display_name TEXT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    paired_at DATETIME NOT NULL,
    last_seen_at DATETIME NULL,
    UNIQUE (connector_id, platform_user_id)
);

CREATE INDEX IF NOT EXISTS idx_connector_allowed_senders_lookup
    ON connector_allowed_senders (connector_id, platform_user_id);

CREATE TABLE IF NOT EXISTS connector_pairing_codes (
    id TEXT PRIMARY KEY NOT NULL,
    connector_id TEXT NOT NULL REFERENCES messaging_connectors(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    expires_at DATETIME NOT NULL,
    consumed_at DATETIME NULL,
    consumed_by_platform_user_id TEXT NULL,
    created_at DATETIME NOT NULL,
    UNIQUE (connector_id, code)
);

CREATE INDEX IF NOT EXISTS idx_connector_pairing_codes_connector_expires
    ON connector_pairing_codes (connector_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS connector_thread_bindings (
    id TEXT PRIMARY KEY NOT NULL,
    connector_id TEXT NOT NULL REFERENCES messaging_connectors(id) ON DELETE CASCADE,
    external_chat_id TEXT NOT NULL,
    external_thread_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    binding_kind TEXT NOT NULL DEFAULT 'session',
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE (connector_id, external_chat_id, external_thread_id)
);

CREATE INDEX IF NOT EXISTS idx_connector_thread_bindings_session
    ON connector_thread_bindings (session_id);

CREATE INDEX IF NOT EXISTS idx_connector_thread_bindings_connector_chat
    ON connector_thread_bindings (connector_id, external_chat_id, external_thread_id);

CREATE TABLE IF NOT EXISTS connector_message_links (
    id TEXT PRIMARY KEY NOT NULL,
    connector_id TEXT NOT NULL REFERENCES messaging_connectors(id) ON DELETE CASCADE,
    session_id TEXT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    message_id TEXT NULL REFERENCES messages(id) ON DELETE CASCADE,
    external_chat_id TEXT NOT NULL,
    external_message_id TEXT NOT NULL,
    direction TEXT NOT NULL DEFAULT 'inbound',
    created_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_connector_message_links_external
    ON connector_message_links (connector_id, external_chat_id, external_message_id);

CREATE INDEX IF NOT EXISTS idx_connector_message_links_session
    ON connector_message_links (session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_connector_message_links_message
    ON connector_message_links (message_id);

CREATE TABLE IF NOT EXISTS connector_events (
    id TEXT PRIMARY KEY NOT NULL,
    connector_id TEXT NOT NULL REFERENCES messaging_connectors(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    level TEXT NOT NULL DEFAULT 'info',
    summary TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_connector_events_connector_created
    ON connector_events (connector_id, created_at DESC);

ALTER TABLE sessions ADD COLUMN origin_connector_id TEXT NULL REFERENCES messaging_connectors(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN origin_platform TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_origin_connector
    ON sessions (origin_connector_id);

ALTER TABLE queued_tasks ADD COLUMN origin_connector_id TEXT NULL REFERENCES messaging_connectors(id) ON DELETE SET NULL;
ALTER TABLE queued_tasks ADD COLUMN origin_platform TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_queued_tasks_origin_connector
    ON queued_tasks (origin_connector_id);
