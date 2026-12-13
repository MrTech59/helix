CREATE TABLE IF NOT EXISTS team_presets (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
    roles_json TEXT NOT NULL DEFAULT '[]',
    max_parallel_workers INTEGER NOT NULL DEFAULT 3,
    max_retries INTEGER NOT NULL DEFAULT 2,
    auto_run_plan INTEGER NOT NULL DEFAULT 0,
    auto_approve_workers INTEGER NOT NULL DEFAULT 0,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teamwork_runs (
    id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    preset_id TEXT,
    goal_prompt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'planning',
    config_json TEXT NOT NULL DEFAULT '{}',
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teamwork_tasks (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES teamwork_runs(id) ON DELETE CASCADE,
    task_key TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    acceptance_criteria TEXT NOT NULL DEFAULT '',
    assigned_role TEXT NOT NULL DEFAULT 'implementer',
    agent_connection_id TEXT,
    depends_on_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    use_worktree INTEGER NOT NULL DEFAULT 0,
    worker_session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    worktree_branch TEXT,
    worktree_merged INTEGER NOT NULL DEFAULT 0,
    retry_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 2,
    result_summary TEXT,
    rework_feedback TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teamwork_notes (
    id TEXT PRIMARY KEY NOT NULL,
    run_id TEXT NOT NULL REFERENCES teamwork_runs(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES teamwork_tasks(id) ON DELETE SET NULL,
    author_role TEXT NOT NULL,
    author_label TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'handoff',
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_teamwork_runs_session_id ON teamwork_runs(session_id);
CREATE INDEX IF NOT EXISTS idx_teamwork_tasks_run_pos ON teamwork_tasks(run_id, position);
CREATE INDEX IF NOT EXISTS idx_teamwork_notes_run_created ON teamwork_notes(run_id, created_at);
