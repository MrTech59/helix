UPDATE sessions
SET parent_session_id = (
    SELECT r.session_id
    FROM teamwork_tasks t
    JOIN teamwork_runs r ON r.id = t.run_id
    WHERE t.worker_session_id = sessions.id
    LIMIT 1
)
WHERE parent_session_id IS NULL
  AND id IN (
      SELECT worker_session_id
      FROM teamwork_tasks
      WHERE worker_session_id IS NOT NULL
  );
