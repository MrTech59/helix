-- Conversation tags & SQLite FTS5 full-text search indexes (Issue #9)

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#3b82f6',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS session_tags (
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_session_tags_tag_id ON session_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_session_tags_session_id ON session_tags(session_id);

-- FTS5 index for session titles
CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(
    session_id UNINDEXED,
    title,
    tokenize = 'unicode61 remove_diacritics 2'
);

-- FTS5 index for persisted user & assistant message contents
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
    message_id UNINDEXED,
    session_id UNINDEXED,
    role UNINDEXED,
    content,
    tokenize = 'unicode61 remove_diacritics 2'
);

-- Backfill existing sessions & messages
INSERT INTO sessions_fts (session_id, title)
SELECT id, title FROM sessions;

INSERT INTO messages_fts (message_id, session_id, role, content)
SELECT id, session_id, role, content
FROM messages
WHERE role IN ('user', 'assistant');

-- Keep sessions_fts synchronized
CREATE TRIGGER IF NOT EXISTS trg_sessions_fts_insert
AFTER INSERT ON sessions
BEGIN
    INSERT INTO sessions_fts (session_id, title) VALUES (NEW.id, NEW.title);
END;

CREATE TRIGGER IF NOT EXISTS trg_sessions_fts_update
AFTER UPDATE OF title ON sessions
BEGIN
    DELETE FROM sessions_fts WHERE session_id = OLD.id;
    INSERT INTO sessions_fts (session_id, title) VALUES (NEW.id, NEW.title);
END;

CREATE TRIGGER IF NOT EXISTS trg_sessions_fts_delete
AFTER DELETE ON sessions
BEGIN
    DELETE FROM sessions_fts WHERE session_id = OLD.id;
END;

-- Keep messages_fts synchronized (only human-readable user/assistant messages)
CREATE TRIGGER IF NOT EXISTS trg_messages_fts_insert
AFTER INSERT ON messages
WHEN NEW.role IN ('user', 'assistant')
BEGIN
    INSERT INTO messages_fts (message_id, session_id, role, content)
    VALUES (NEW.id, NEW.session_id, NEW.role, NEW.content);
END;

CREATE TRIGGER IF NOT EXISTS trg_messages_fts_update
AFTER UPDATE OF content, role ON messages
BEGIN
    DELETE FROM messages_fts WHERE message_id = OLD.id;
    INSERT INTO messages_fts (message_id, session_id, role, content)
    SELECT NEW.id, NEW.session_id, NEW.role, NEW.content
    WHERE NEW.role IN ('user', 'assistant');
END;

CREATE TRIGGER IF NOT EXISTS trg_messages_fts_delete
AFTER DELETE ON messages
BEGIN
    DELETE FROM messages_fts WHERE message_id = OLD.id;
END;
