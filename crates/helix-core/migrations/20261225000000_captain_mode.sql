-- Captain Mode: session_kind on sessions, visibility & metadata_json on messages,
-- supporting indexes, and updated pending_session_questions triggers so internal
-- Captain traces never clear visible unanswered user questions.

ALTER TABLE sessions
    ADD COLUMN session_kind TEXT NOT NULL DEFAULT 'standard';

ALTER TABLE messages
    ADD COLUMN visibility TEXT NOT NULL DEFAULT 'visible';

ALTER TABLE messages
    ADD COLUMN metadata_json TEXT;

CREATE INDEX IF NOT EXISTS idx_sessions_session_kind
    ON sessions (session_kind);

CREATE INDEX IF NOT EXISTS idx_sessions_parent_session_id
    ON sessions (parent_session_id);

CREATE INDEX IF NOT EXISTS idx_messages_session_visibility_created
    ON messages (session_id, visibility, created_at);

-- Update pending_session_questions triggers so internal Captain messages
-- (visibility = 'internal') do not clear or register pending user questions.
DROP TRIGGER IF EXISTS trg_pending_questions_tool_insert;
DROP TRIGGER IF EXISTS trg_pending_questions_user_insert;
DROP TRIGGER IF EXISTS trg_pending_questions_message_update;

CREATE TRIGGER trg_pending_questions_tool_insert
AFTER INSERT ON messages
WHEN NEW.role = 'tool' AND NEW.visibility = 'visible'
BEGIN
    DELETE FROM pending_session_questions
    WHERE session_id = NEW.session_id
      AND (
          COALESCE(julianday(created_at), 0.0) < COALESCE(julianday(NEW.created_at), 0.0)
          OR (
              COALESCE(julianday(created_at), 0.0) = COALESCE(julianday(NEW.created_at), 0.0)
              AND message_rowid < NEW.rowid
          )
      );

    INSERT OR REPLACE INTO pending_session_questions (
        message_id,
        session_id,
        content,
        created_at,
        message_rowid
    )
    SELECT NEW.id, NEW.session_id, NEW.content, NEW.created_at, NEW.rowid
    WHERE INSTR(LOWER(NEW.content), 'ask_question') > 0
      AND json_valid(NEW.content)
      AND (
          LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.name'), ''))) = 'ask_question'
          OR (
              TRIM(COALESCE(json_extract(NEW.content, '$.name'), '')) = ''
              AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.title'), ''))) IN ('ask_question', 'run ask_question')
          )
      )
      AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.status'), ''))) NOT IN (
          'completed', 'failed', 'cancelled', 'canceled', 'error', 'killed', 'stopped'
      )
      AND NOT EXISTS (
          SELECT 1 FROM messages later
          WHERE later.session_id = NEW.session_id
            AND later.visibility = 'visible'
            AND later.role IN ('user', 'tool')
            AND (
                COALESCE(julianday(later.created_at), 0.0) > COALESCE(julianday(NEW.created_at), 0.0)
                OR (
                    COALESCE(julianday(later.created_at), 0.0) = COALESCE(julianday(NEW.created_at), 0.0)
                    AND later.rowid > NEW.rowid
                )
            )
      );
END;

CREATE TRIGGER trg_pending_questions_user_insert
AFTER INSERT ON messages
WHEN NEW.role = 'user' AND NEW.visibility = 'visible'
BEGIN
    DELETE FROM pending_session_questions
    WHERE session_id = NEW.session_id
      AND (
          COALESCE(julianday(created_at), 0.0) < COALESCE(julianday(NEW.created_at), 0.0)
          OR (
              COALESCE(julianday(created_at), 0.0) = COALESCE(julianday(NEW.created_at), 0.0)
              AND message_rowid < NEW.rowid
          )
      );
END;

CREATE TRIGGER trg_pending_questions_message_update
AFTER UPDATE OF role, content, created_at, visibility ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;

    DELETE FROM pending_session_questions
    WHERE NEW.visibility = 'visible'
      AND NEW.role IN ('user', 'tool')
      AND session_id = NEW.session_id
      AND (
          COALESCE(julianday(created_at), 0.0) < COALESCE(julianday(NEW.created_at), 0.0)
          OR (
              COALESCE(julianday(created_at), 0.0) = COALESCE(julianday(NEW.created_at), 0.0)
              AND message_rowid < NEW.rowid
          )
      );

    INSERT OR REPLACE INTO pending_session_questions (
        message_id,
        session_id,
        content,
        created_at,
        message_rowid
    )
    SELECT NEW.id, NEW.session_id, NEW.content, NEW.created_at, NEW.rowid
    WHERE NEW.visibility = 'visible'
      AND NEW.role = 'tool'
      AND INSTR(LOWER(NEW.content), 'ask_question') > 0
      AND json_valid(NEW.content)
      AND (
          LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.name'), ''))) = 'ask_question'
          OR (
              TRIM(COALESCE(json_extract(NEW.content, '$.name'), '')) = ''
              AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.title'), ''))) IN ('ask_question', 'run ask_question')
          )
      )
      AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.status'), ''))) NOT IN (
          'completed', 'failed', 'cancelled', 'canceled', 'error', 'killed', 'stopped'
      )
      AND NOT EXISTS (
          SELECT 1 FROM messages later
          WHERE later.session_id = NEW.session_id
            AND later.visibility = 'visible'
            AND later.role IN ('user', 'tool')
            AND (
                COALESCE(julianday(later.created_at), 0.0) > COALESCE(julianday(NEW.created_at), 0.0)
                OR (
                    COALESCE(julianday(later.created_at), 0.0) = COALESCE(julianday(NEW.created_at), 0.0)
                    AND later.rowid > NEW.rowid
                )
            )
      );
END;
