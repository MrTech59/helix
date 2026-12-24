CREATE TABLE IF NOT EXISTS issue_filter_presets (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    filters_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issue_view_states (
    scope_key TEXT PRIMARY KEY NOT NULL,
    filters_json TEXT NOT NULL,
    active_preset_id TEXT REFERENCES issue_filter_presets(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
);
