CREATE TABLE IF NOT EXISTS worktree_repo_trust (
    repo_root TEXT PRIMARY KEY,
    trusted INTEGER NOT NULL DEFAULT 0,
    config_hash TEXT NOT NULL DEFAULT '',
    approved_at DATETIME,
    updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS worktree_checkpoints (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    turn_id TEXT NOT NULL,
    message_id TEXT,
    worktree_path TEXT NOT NULL,
    repo_root TEXT NOT NULL,
    git_ref TEXT NOT NULL,
    commit_sha TEXT NOT NULL,
    head_sha TEXT NOT NULL,
    tree_sha TEXT NOT NULL,
    prompt_preview TEXT NOT NULL DEFAULT '',
    changed_files_count INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_worktree_checkpoints_session_created
    ON worktree_checkpoints(session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_worktree_checkpoints_git_ref
    ON worktree_checkpoints(git_ref);
