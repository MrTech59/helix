CREATE TABLE IF NOT EXISTS chat_macros (
    id TEXT PRIMARY KEY NOT NULL,
    trigger TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    template TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
