ALTER TABLE team_presets ADD COLUMN auto_merge_worktrees INTEGER NOT NULL DEFAULT 1;
ALTER TABLE teamwork_tasks ADD COLUMN worktree_merge_error TEXT;
