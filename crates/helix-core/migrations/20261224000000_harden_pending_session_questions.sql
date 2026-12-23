-- Harden pending_session_questions triggers and backfill:
-- 1. Exclude additional terminal statuses (`killed`, `stopped`) matching `service.rs`.
-- 2. Compare message timestamps using `julianday(created_at)` so legacy SQLite
--    `CURRENT_TIMESTAMP` (`YYYY-MM-DD HH:MM:SS`) and RFC3339 (`YYYY-MM-DDTHH:MM:SS...`)
--    never mis-order on the same calendar day.

DROP TRIGGER IF EXISTS trg_pending_questions_tool_insert;
DROP TRIGGER IF EXISTS trg_pending_questions_user_insert;
DROP TRIGGER IF EXISTS trg_pending_questions_message_update;
DROP TRIGGER IF EXISTS trg_pending_questions_message_delete;

-- Rebuild pending_session_questions cleanly from existing messages
DELETE FROM pending_session_questions;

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
      LOWER(TRIM(COALESCE(json_extract(m.content, '$.name'), ''))) = 'ask_question'
      OR (
          TRIM(COALESCE(json_extract(m.content, '$.name'), '')) = ''
          AND LOWER(TRIM(COALESCE(json_extract(m.content, '$.title'), ''))) IN ('ask_question', 'run ask_question')
      )
  )
  AND LOWER(TRIM(COALESCE(json_extract(m.content, '$.status'), ''))) NOT IN (
      'completed', 'failed', 'cancelled', 'canceled', 'error', 'killed', 'stopped'
  )
  AND NOT EXISTS (
      SELECT 1 FROM messages later
      WHERE later.session_id = m.session_id
        AND later.role IN ('user', 'tool')
        AND (
            COALESCE(julianday(later.created_at), 0.0) > COALESCE(julianday(m.created_at), 0.0)
            OR (
                COALESCE(julianday(later.created_at), 0.0) = COALESCE(julianday(m.created_at), 0.0)
                AND later.rowid > m.rowid
            )
        )
  );

-- Track new active ask_question tool calls and clear any earlier pending questions on subsequent tool calls
CREATE TRIGGER trg_pending_questions_tool_insert
AFTER INSERT ON messages
WHEN NEW.role = 'tool'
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

-- Clear pending questions when a subsequent user message is inserted
CREATE TRIGGER trg_pending_questions_user_insert
AFTER INSERT ON messages
WHEN NEW.role = 'user'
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

-- Keep pending_session_questions synchronized on message updates
CREATE TRIGGER trg_pending_questions_message_update
AFTER UPDATE OF role, content, created_at ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;

    DELETE FROM pending_session_questions
    WHERE NEW.role IN ('user', 'tool')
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
    WHERE NEW.role = 'tool'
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

-- Clean up if a question message is deleted
CREATE TRIGGER trg_pending_questions_message_delete
AFTER DELETE ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;
END;
