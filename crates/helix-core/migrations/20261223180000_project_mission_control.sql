-- Phase 1 (#37): Project Mission Control metadata & lifecycle columns
ALTER TABLE projects ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE projects ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN group_name TEXT;
ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN accent_color TEXT;

CREATE INDEX IF NOT EXISTS idx_projects_mission_control
    ON projects (lifecycle_status, pinned DESC, sort_order ASC, updated_at DESC);
