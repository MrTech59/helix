CREATE TABLE IF NOT EXISTS agent_skill_preferences (
    project_id TEXT NOT NULL DEFAULT '',
    skill_key TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, skill_key)
);

CREATE INDEX IF NOT EXISTS idx_agent_skill_preferences_project
    ON agent_skill_preferences (project_id);
