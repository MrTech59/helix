ALTER TABLE worker_nodes ADD COLUMN environment_id TEXT;
ALTER TABLE worker_nodes ADD COLUMN max_permission_mode TEXT NOT NULL DEFAULT 'allow_all';
ALTER TABLE paired_devices ADD COLUMN scopes TEXT NOT NULL DEFAULT 'rpc:full';
