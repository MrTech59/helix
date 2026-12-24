-- Webhook & event-driven automations (#25).

ALTER TABLE automations ADD COLUMN trigger_type TEXT NOT NULL DEFAULT 'schedule';
ALTER TABLE automations ADD COLUMN webhook_trigger_id TEXT;
ALTER TABLE automations ADD COLUMN webhook_provider TEXT NOT NULL DEFAULT 'generic';
ALTER TABLE automations ADD COLUMN webhook_secret_ciphertext BLOB;
ALTER TABLE automations ADD COLUMN webhook_secret_nonce BLOB;
ALTER TABLE automations ADD COLUMN webhook_secret_preview TEXT;
ALTER TABLE automations ADD COLUMN event_filter_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE automations ADD COLUMN rate_limit_per_minute INTEGER NOT NULL DEFAULT 30;

CREATE UNIQUE INDEX IF NOT EXISTS idx_automations_webhook_trigger_id
    ON automations(webhook_trigger_id)
    WHERE webhook_trigger_id IS NOT NULL;

ALTER TABLE automation_runs ADD COLUMN queued_task_id TEXT REFERENCES queued_tasks(id) ON DELETE SET NULL;
ALTER TABLE automation_runs ADD COLUMN webhook_delivery_id TEXT;

CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY NOT NULL,
    automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    trigger_id TEXT NOT NULL,
    delivery_id TEXT,
    event_type TEXT,
    provider TEXT NOT NULL DEFAULT 'generic',
    status TEXT NOT NULL,
    http_status INTEGER NOT NULL DEFAULT 200,
    reason TEXT,
    request_headers_json TEXT NOT NULL DEFAULT '{}',
    payload_preview TEXT NOT NULL DEFAULT '',
    resolved_prompt TEXT,
    automation_run_id TEXT REFERENCES automation_runs(id) ON DELETE SET NULL,
    session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
    queued_task_id TEXT REFERENCES queued_tasks(id) ON DELETE SET NULL,
    teamwork_run_id TEXT REFERENCES teamwork_runs(id) ON DELETE SET NULL,
    received_at DATETIME NOT NULL,
    processed_at DATETIME
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_automation_received
    ON webhook_deliveries(automation_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_automation_delivery
    ON webhook_deliveries(automation_id, delivery_id)
    WHERE delivery_id IS NOT NULL;
