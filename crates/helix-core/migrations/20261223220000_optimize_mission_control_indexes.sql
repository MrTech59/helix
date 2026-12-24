-- Optimize Mission Control & Unified Inbox performance:
-- 1. Add missing indexes on messages and sessions to eliminate full table scans.
-- 2. Maintain a tiny trigger-backed pending_session_questions table so
--    get_inbox_summary() / get_project_activity_rollup() never scan the entire
--    messages table with LOWER(content) LIKE '%ask_question%'.

CREATE INDEX IF NOT EXISTS idx_messages_session_created
    ON messages (session_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_messages_session_role_created
    ON messages (session_id, role, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_sessions_project_updated
    ON sessions (project_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS pending_session_questions (
    message_id TEXT PRIMARY KEY NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at DATETIME NOT NULL,
    message_rowid INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_session_questions_session
    ON pending_session_questions (session_id, created_at DESC, message_rowid DESC);

CREATE INDEX IF NOT EXISTS idx_pending_session_questions_created
    ON pending_session_questions (created_at DESC, message_rowid DESC);

-- One-time backfill of currently unanswered ask_question tool messages
INSERT OR REPLACE INTO pending_session_questions (
    message_id,
    session_id,
    content,
    created_at,
    message_rowid
)
SELECT m.id, m.session_id, m.content, m.created_at, m.rowid
FROM messages m
WHERE m.role = 'tool'
  AND INSTR(LOWER(m.content), 'ask_question') > 0
  AND json_valid(m.content)
  AND (
      LOWER(COALESCE(json_extract(m.content, '$.name'), '')) = 'ask_question'
      OR INSTR(LOWER(COALESCE(json_extract(m.content, '$.title'), '')), 'ask_question') > 0
  )
  AND NOT EXISTS (
      SELECT 1 FROM messages u
      WHERE u.session_id = m.session_id
        AND u.role = 'user'
        AND (
            u.created_at > m.created_at
            OR (u.created_at = m.created_at AND u.rowid > m.rowid)
        )
  );

-- Track new ask_question tool messages
CREATE TRIGGER IF NOT EXISTS trg_pending_questions_tool_insert
AFTER INSERT ON messages
WHEN NEW.role = 'tool'
  AND INSTR(LOWER(NEW.content), 'ask_question') > 0
  AND json_valid(NEW.content)
  AND (
      LOWER(COALESCE(json_extract(NEW.content, '$.name'), '')) = 'ask_question'
      OR INSTR(LOWER(COALESCE(json_extract(NEW.content, '$.title'), '')), 'ask_question') > 0
  )
BEGIN
    INSERT OR REPLACE INTO pending_session_questions (
        message_id,
        session_id,
        content,
        created_at,
        message_rowid
    )
    SELECT NEW.id, NEW.session_id, NEW.content, NEW.created_at, NEW.rowid
    WHERE NOT EXISTS (
        SELECT 1 FROM messages u
        WHERE u.session_id = NEW.session_id
          AND u.role = 'user'
          AND (
              u.created_at > NEW.created_at
              OR (u.created_at = NEW.created_at AND u.rowid > NEW.rowid)
          )
    );
END;

-- Clear pending questions when a subsequent user message is inserted
CREATE TRIGGER IF NOT EXISTS trg_pending_questions_user_insert
AFTER INSERT ON messages
WHEN NEW.role = 'user'
BEGIN
    DELETE FROM pending_session_questions
    WHERE session_id = NEW.session_id
      AND (
          created_at < NEW.created_at
          OR (created_at = NEW.created_at AND message_rowid < NEW.rowid)
      );
END;

-- Keep pending_session_questions synchronized on message updates
CREATE TRIGGER IF NOT EXISTS trg_pending_questions_message_update
AFTER UPDATE OF role, content, created_at ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;

    DELETE FROM pending_session_questions
    WHERE NEW.role = 'user'
      AND session_id = NEW.session_id
      AND (
          created_at < NEW.created_at
          OR (created_at = NEW.created_at AND message_rowid < NEW.rowid)
      );

    INSERT OR REPLACE INTO pending_session_questions (
        message_id,
        session_id,
        content,
        created_at,
        message_rowid
    )
    SELECT NEW.id, NEW.session_id, NEW.content, NEW.created_at, NEW.rowid
    WHERE NEW.role = 'tool'
      AND INSTR(LOWER(NEW.content), 'ask_question') > 0
      AND json_valid(NEW.content)
      AND (
          LOWER(COALESCE(json_extract(NEW.content, '$.name'), '')) = 'ask_question'
          OR INSTR(LOWER(COALESCE(json_extract(NEW.content, '$.title'), '')), 'ask_question') > 0
      )
      AND NOT EXISTS (
          SELECT 1 FROM messages u
          WHERE u.session_id = NEW.session_id
            AND u.role = 'user'
            AND (
                u.created_at > NEW.created_at
                OR (u.created_at = NEW.created_at AND u.rowid > NEW.rowid)
            )
      );
END;

-- Clean up if a question message is deleted
CREATE TRIGGER IF NOT EXISTS trg_pending_questions_message_delete
AFTER DELETE ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;
END;
