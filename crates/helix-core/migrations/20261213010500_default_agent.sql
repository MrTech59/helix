ALTER TABLE agent_connections ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0;

UPDATE agent_connections
SET is_default = 1
WHERE id = (SELECT id FROM agent_connections ORDER BY created_at ASC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM agent_connections WHERE is_default = 1);
