CREATE TABLE IF NOT EXISTS session_turn_metrics (
    id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL,
    project_id TEXT,
    agent_connection_id TEXT,
    agent_name TEXT,
    model_id TEXT,
    steps INTEGER NOT NULL DEFAULT 1,
    llm_ms INTEGER NOT NULL DEFAULT 0,
    tool_ms INTEGER NOT NULL DEFAULT 0,
    ttft_ms INTEGER,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cached_read_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_turn_metrics_created_at
    ON session_turn_metrics(created_at);

CREATE INDEX IF NOT EXISTS idx_session_turn_metrics_session_id
    ON session_turn_metrics(session_id);
