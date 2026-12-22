CREATE TABLE IF NOT EXISTS mcp_oauth_credentials (
    mcp_server_id TEXT PRIMARY KEY REFERENCES mcp_servers(id) ON DELETE CASCADE,
    issuer TEXT,
    authorization_endpoint TEXT,
    token_endpoint TEXT,
    registration_endpoint TEXT,
    client_id TEXT,
    client_secret_enc BLOB,
    client_secret_nonce BLOB,
    access_token_enc BLOB,
    access_token_nonce BLOB,
    refresh_token_enc BLOB,
    refresh_token_nonce BLOB,
    token_type TEXT,
    scope TEXT,
    expires_at TEXT,
    updated_at TEXT NOT NULL
);
