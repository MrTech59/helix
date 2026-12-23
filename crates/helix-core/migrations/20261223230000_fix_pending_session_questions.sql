-- Fix false positives in pending_session_questions:
-- 1. Only match real `ask_question` tool calls (not arbitrary tools like `run_command`
--    whose `title` happens to contain the substring `ask_question`).
-- 2. Exclude terminal statuses (`completed`, `failed`, `cancelled`, `canceled`, `error`)
--    so Turn 2 completion updates for an already-answered `ask_question` do not re-appear.
-- 3. Clear earlier pending questions when a subsequent `tool` or `user` message is
--    inserted in the same session (matching `QuestionChoiceCard.tsx`).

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
  AND LOWER(TRIM(COALESCE(json_extract(m.content, '$.status'), ''))) NOT IN ('completed', 'failed', 'cancelled', 'canceled', 'error')
  AND NOT EXISTS (
      SELECT 1 FROM messages later
      WHERE later.session_id = m.session_id
        AND later.role IN ('user', 'tool')
        AND (
            later.created_at > m.created_at
            OR (later.created_at = m.created_at AND later.rowid > m.rowid)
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
    WHERE INSTR(LOWER(NEW.content), 'ask_question') > 0
      AND json_valid(NEW.content)
      AND (
          LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.name'), ''))) = 'ask_question'
          OR (
              TRIM(COALESCE(json_extract(NEW.content, '$.name'), '')) = ''
              AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.title'), ''))) IN ('ask_question', 'run ask_question')
          )
      )
      AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.status'), ''))) NOT IN ('completed', 'failed', 'cancelled', 'canceled', 'error')
      AND NOT EXISTS (
          SELECT 1 FROM messages later
          WHERE later.session_id = NEW.session_id
            AND later.role IN ('user', 'tool')
            AND (
                later.created_at > NEW.created_at
                OR (later.created_at = NEW.created_at AND later.rowid > NEW.rowid)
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
          created_at < NEW.created_at
          OR (created_at = NEW.created_at AND message_rowid < NEW.rowid)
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
          LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.name'), ''))) = 'ask_question'
          OR (
              TRIM(COALESCE(json_extract(NEW.content, '$.name'), '')) = ''
              AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.title'), ''))) IN ('ask_question', 'run ask_question')
          )
      )
      AND LOWER(TRIM(COALESCE(json_extract(NEW.content, '$.status'), ''))) NOT IN ('completed', 'failed', 'cancelled', 'canceled', 'error')
      AND NOT EXISTS (
          SELECT 1 FROM messages later
          WHERE later.session_id = NEW.session_id
            AND later.role IN ('user', 'tool')
            AND (
                later.created_at > NEW.created_at
                OR (later.created_at = NEW.created_at AND later.rowid > NEW.rowid)
            )
      );
END;

-- Clean up if a question message is deleted
CREATE TRIGGER trg_pending_questions_message_delete
AFTER DELETE ON messages
BEGIN
    DELETE FROM pending_session_questions WHERE message_id = OLD.id;
END;
