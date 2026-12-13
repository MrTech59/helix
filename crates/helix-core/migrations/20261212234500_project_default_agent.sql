ALTER TABLE projects ADD COLUMN default_agent_connection_id TEXT REFERENCES agent_connections(id) ON DELETE SET NULL;
