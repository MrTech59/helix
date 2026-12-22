-- Scheduled / cron automations and project-level unattended task queue.

CREATE TABLE IF NOT EXISTS automations (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    working_dir TEXT,
    execution_mode TEXT NOT NULL DEFAULT 'prompt',
    agent_connection_id TEXT REFERENCES agent_connections(id) ON DELETE SET NULL,
    config_options_json TEXT NOT NULL DEFAULT '{}',
    team_preset_id TEXT REFERENCES team_presets(id) ON DELETE SET NULL,
    prompt_template TEXT NOT NULL,
    cron_expression TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    enabled BOOLEAN NOT NULL DEFAULT 1,
    target_node_id TEXT REFERENCES worker_nodes(id) ON DELETE SET NULL,
    use_worktree BOOLEAN NOT NULL DEFAULT 0,
    permission_policy TEXT NOT NULL DEFAULT 'allow-all',
    notify_on_completion BOOLEAN NOT NULL DEFAULT 1,
    notify_on_failure BOOLEAN NOT NULL DEFAULT 1,
    last_run_at DATETIME,
    next_run_at DATETIME,
    last_status TEXT,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_automations_enabled_next_run
    ON automations(enabled, next_run_at);

CREATE TABLE IF NOT EXISTS automation_runs (
    id TEXT PRIMARY KEY NOT NULL,
    automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    trigger TEXT NOT NULL DEFAULT 'schedule',
    status TEXT NOT NULL DEFAULT 'running',
    session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    teamwork_run_id TEXT REFERENCES teamwork_runs(id) ON DELETE SET NULL,
    remote_task_id TEXT,
    resolved_prompt TEXT NOT NULL DEFAULT '',
    output_summary TEXT,
    error TEXT,
    started_at DATETIME NOT NULL,
    finished_at DATETIME,
    created_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_automation_runs_automation_started
    ON automation_runs(automation_id, started_at DESC);

CREATE TABLE IF NOT EXISTS project_task_queue_configs (
    project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    max_concurrency INTEGER NOT NULL DEFAULT 1,
    auto_start BOOLEAN NOT NULL DEFAULT 1,
    default_agent_connection_id TEXT REFERENCES agent_connections(id) ON DELETE SET NULL,
    default_team_preset_id TEXT REFERENCES team_presets(id) ON DELETE SET NULL,
    default_target_node_id TEXT REFERENCES worker_nodes(id) ON DELETE SET NULL,
    default_use_worktree BOOLEAN NOT NULL DEFAULT 1,
    updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS queued_tasks (
    id TEXT PRIMARY KEY NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    priority INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    execution_mode TEXT NOT NULL DEFAULT 'prompt',
    agent_connection_id TEXT REFERENCES agent_connections(id) ON DELETE SET NULL,
    config_options_json TEXT NOT NULL DEFAULT '{}',
    team_preset_id TEXT REFERENCES team_presets(id) ON DELETE SET NULL,
    target_node_id TEXT REFERENCES worker_nodes(id) ON DELETE SET NULL,
    use_worktree BOOLEAN NOT NULL DEFAULT 1,
    worktree_path TEXT,
    worktree_branch TEXT,
    session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    teamwork_run_id TEXT REFERENCES teamwork_runs(id) ON DELETE SET NULL,
    remote_task_id TEXT,
    source_provider TEXT,
    source_issue_key TEXT,
    source_issue_url TEXT,
    source_issue_title TEXT,
    claimed_by TEXT,
    claimed_at DATETIME,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_retries INTEGER NOT NULL DEFAULT 1,
    result_summary TEXT,
    error TEXT,
    diff_summary_json TEXT,
    pr_url TEXT,
    started_at DATETIME,
    completed_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_queued_tasks_project_status_order
    ON queued_tasks(project_id, status, priority DESC, position ASC, created_at ASC);
