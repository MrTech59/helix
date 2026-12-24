use std::collections::HashSet;
use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit, OsRng, rand_core::RngCore};
use aes_gcm::{Aes256Gcm, Nonce};
use chrono::Utc;
use serde_json::Value;
use sqlx::{query, query_as};
use uuid::Uuid;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::db::Db;
use crate::models::{SecretMetadata, SecretStoreInfo, SecretsAccessConfig};

pub const SECRETS_ACCESS_CONFIG_KEY: &str = "secrets_access_config";

pub async fn load_secrets_access_config(db: &Db) -> SecretsAccessConfig {
    let row: Option<(String,)> = query_as("SELECT value FROM app_settings WHERE key = ?")
        .bind(SECRETS_ACCESS_CONFIG_KEY)
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
    match row {
        Some((raw,)) => serde_json::from_str::<SecretsAccessConfig>(&raw).unwrap_or_default(),
        None => SecretsAccessConfig::default(),
    }
}

pub async fn save_secrets_access_config(
    db: &Db,
    config: SecretsAccessConfig,
) -> Result<SecretsAccessConfig, String> {
    let serialized = serde_json::to_string(&config).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    query(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(SECRETS_ACCESS_CONFIG_KEY)
    .bind(&serialized)
    .bind(&now)
    .execute(db)
    .await
    .map_err(|e| e.to_string())?;
    Ok(config)
}

pub fn resolve_secrets_access_enabled(
    global_cfg: &SecretsAccessConfig,
    project_mode: Option<&str>,
) -> bool {
    match project_mode.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("enabled") => true,
        Some("disabled") => false,
        _ => global_cfg.enabled,
    }
}

pub fn secret_permission_tool_key(canonical_name: &str) -> String {
    format!("secret:{}", canonical_name)
}

const KEYRING_SERVICE: &str = "helix-acp";
const KEYRING_ACCOUNT: &str = "master-key";
const ENV_MASTER_KEY: &str = "HELIX_MASTER_KEY";
const ENV_MASTER_KEY_FILE: &str = "HELIX_MASTER_KEY_FILE";
const LOCAL_KEY_FILENAME: &str = "helix.key";
const MAX_SECRET_NAME_LEN: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretKeySource {
    EnvVar,
    KeyFile,
    OsKeychain,
    LocalKeyFile,
    Ephemeral,
}

impl SecretKeySource {
    pub fn label(&self) -> &'static str {
        match self {
            SecretKeySource::EnvVar => "env",
            SecretKeySource::KeyFile => "key_file",
            SecretKeySource::OsKeychain => "os_keychain",
            SecretKeySource::LocalKeyFile => "local_key_file",
            SecretKeySource::Ephemeral => "ephemeral",
        }
    }
}

#[derive(Zeroize, ZeroizeOnDrop)]
struct MasterKey([u8; 32]);

pub struct SecretStore {
    master_key: MasterKey,
    source: SecretKeySource,
}

impl Default for SecretStore {
    fn default() -> Self {
        Self::ephemeral()
    }
}

impl SecretStore {
    pub fn ephemeral() -> Self {
        Self::with_master_key(generate_random_key(), SecretKeySource::Ephemeral)
    }

    pub fn with_master_key(key: [u8; 32], source: SecretKeySource) -> Self {
        Self {
            master_key: MasterKey(key),
            source,
        }
    }

    pub fn init(fallback_dir: Option<&Path>) -> Result<Self, String> {
        if let Ok(raw) = std::env::var(ENV_MASTER_KEY) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                let key = decode_hex_key(trimmed)
                    .map_err(|e| format!("Invalid {}: {}", ENV_MASTER_KEY, e))?;
                return Ok(Self::with_master_key(key, SecretKeySource::EnvVar));
            }
        }

        if let Ok(path_str) = std::env::var(ENV_MASTER_KEY_FILE) {
            let trimmed = path_str.trim();
            if !trimmed.is_empty() {
                let content = std::fs::read_to_string(trimmed).map_err(|e| {
                    format!("Failed to read {} ({}): {}", ENV_MASTER_KEY_FILE, trimmed, e)
                })?;
                let key = decode_hex_key(content.trim()).map_err(|e| {
                    format!("Invalid key in {} ({}): {}", ENV_MASTER_KEY_FILE, trimmed, e)
                })?;
                return Ok(Self::with_master_key(key, SecretKeySource::KeyFile));
            }
        }

        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT) {
            match entry.get_password() {
                Ok(stored) => {
                    if let Ok(key) = decode_hex_key(stored.trim()) {
                        return Ok(Self::with_master_key(key, SecretKeySource::OsKeychain));
                    }
                    // If the stored entry is corrupted/unexpected, try regenerating below.
                }
                Err(keyring::Error::NoEntry) => {
                    let key = generate_random_key();
                    let encoded = Zeroizing::new(hex::encode(key));
                    if entry.set_password(&encoded).is_ok() {
                        return Ok(Self::with_master_key(key, SecretKeySource::OsKeychain));
                    }
                }
                Err(_) => {
                    // Headless / unavailable OS keyring: fall through to local keyfile.
                }
            }
        }

        if let Some(dir) = fallback_dir {
            return Self::init_from_keyfile_dir(dir);
        }

        Err(
            "Unable to initialize secret master key: no HELIX_MASTER_KEY, OS keychain, or fallback directory available"
                .to_string(),
        )
    }

    pub fn init_from_keyfile_dir(dir: &Path) -> Result<Self, String> {
        let key_path = dir.join(LOCAL_KEY_FILENAME);
        if key_path.exists() {
            let content = std::fs::read_to_string(&key_path)
                .map_err(|e| format!("Failed to read keyfile '{}': {}", key_path.display(), e))?;
            let key = decode_hex_key(content.trim())
                .map_err(|e| format!("Invalid keyfile '{}': {}", key_path.display(), e))?;
            return Ok(Self::with_master_key(key, SecretKeySource::LocalKeyFile));
        }

        if !dir.as_os_str().is_empty() {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("Failed to create keyfile directory '{}': {}", dir.display(), e))?;
        }

        let key = generate_random_key();
        let encoded = Zeroizing::new(hex::encode(key));
        std::fs::write(&key_path, encoded.as_bytes())
            .map_err(|e| format!("Failed to write keyfile '{}': {}", key_path.display(), e))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perms = std::fs::Permissions::from_mode(0o600);
            if let Err(e) = std::fs::set_permissions(&key_path, perms) {
                eprintln!(
                    "[helix] Warning: failed to set 0600 permissions on {}: {}",
                    key_path.display(),
                    e
                );
            }
        }

        eprintln!(
            "[helix] Warning: OS keychain unavailable and {} not set; generated local master keyfile at {}",
            ENV_MASTER_KEY,
            key_path.display()
        );

        Ok(Self::with_master_key(key, SecretKeySource::LocalKeyFile))
    }

    pub fn info(&self) -> SecretStoreInfo {
        SecretStoreInfo {
            backend: self.source.label().to_string(),
        }
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<(Vec<u8>, Vec<u8>), String> {
        let cipher = Aes256Gcm::new_from_slice(&self.master_key.0)
            .map_err(|e| format!("Cipher init failed: {}", e))?;
        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| format!("Encryption failed: {}", e))?;
        Ok((ciphertext, nonce_bytes.to_vec()))
    }

    pub fn decrypt(&self, ciphertext: &[u8], nonce_bytes: &[u8]) -> Result<Zeroizing<String>, String> {
        if nonce_bytes.len() != 12 {
            return Err("Invalid secret nonce length".to_string());
        }
        let cipher = Aes256Gcm::new_from_slice(&self.master_key.0)
            .map_err(|e| format!("Cipher init failed: {}", e))?;
        let nonce = Nonce::from_slice(nonce_bytes);
        let plaintext = cipher
            .decrypt(nonce, ciphertext)
            .map_err(|_| "Failed to decrypt secret (wrong master key or corrupted data)".to_string())?;
        let text = String::from_utf8(plaintext)
            .map_err(|_| "Decrypted secret is not valid UTF-8".to_string())?;
        Ok(Zeroizing::new(text))
    }

    pub async fn list_secrets(&self, db: &Db) -> Result<Vec<SecretMetadata>, String> {
        query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets ORDER BY name COLLATE NOCASE ASC",
        )
        .fetch_all(db)
        .await
        .map_err(|e| e.to_string())
    }

    pub async fn create_secret(
        &self,
        db: &Db,
        name: &str,
        value: &str,
        description: &str,
    ) -> Result<SecretMetadata, String> {
        let clean_name = validate_secret_name(name)?;
        if value.is_empty() {
            return Err("Secret value cannot be empty".to_string());
        }
        let (ciphertext, nonce) = self.encrypt(value)?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now();
        let desc = description.trim().to_string();

        query(
            "INSERT INTO secrets (id, name, description, ciphertext, nonce, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&clean_name)
        .bind(&desc)
        .bind(&ciphertext)
        .bind(&nonce)
        .bind(&now)
        .bind(&now)
        .execute(db)
        .await
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("UNIQUE") {
                format!("A secret named '{}' already exists", clean_name)
            } else {
                msg
            }
        })?;

        query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets WHERE id = ?",
        )
        .bind(&id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())
    }

    pub async fn upsert_secret(
        &self,
        db: &Db,
        name: &str,
        value: &str,
        description: Option<&str>,
    ) -> Result<SecretMetadata, String> {
        let clean_name = validate_secret_name(name)?;
        if value.is_empty() {
            return Err("Secret value cannot be empty".to_string());
        }

        let existing: Option<(String,)> =
            query_as("SELECT id FROM secrets WHERE name = ? COLLATE NOCASE")
                .bind(&clean_name)
                .fetch_optional(db)
                .await
                .map_err(|e| e.to_string())?;

        if let Some((id,)) = existing {
            self.update_secret(db, &id, None, Some(value), description)
                .await
        } else {
            self.create_secret(db, &clean_name, value, description.unwrap_or(""))
                .await
        }
    }

    pub async fn update_secret(
        &self,
        db: &Db,
        id: &str,
        name: Option<&str>,
        value: Option<&str>,
        description: Option<&str>,
    ) -> Result<SecretMetadata, String> {
        let current = query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("Secret '{}' not found", id))?;

        let next_name = match name {
            Some(n) => validate_secret_name(n)?,
            None => current.name,
        };
        let next_desc = match description {
            Some(d) => d.trim().to_string(),
            None => current.description,
        };
        let now = Utc::now();

        if let Some(new_val) = value {
            if new_val.is_empty() {
                return Err("Secret value cannot be empty".to_string());
            }
            let (ciphertext, nonce) = self.encrypt(new_val)?;
            query(
                "UPDATE secrets SET name = ?, description = ?, ciphertext = ?, nonce = ?, updated_at = ? WHERE id = ?",
            )
            .bind(&next_name)
            .bind(&next_desc)
            .bind(&ciphertext)
            .bind(&nonce)
            .bind(&now)
            .bind(id)
            .execute(db)
            .await
            .map_err(|e| {
                let msg = e.to_string();
                if msg.contains("UNIQUE") {
                    format!("A secret named '{}' already exists", next_name)
                } else {
                    msg
                }
            })?;
        } else {
            query("UPDATE secrets SET name = ?, description = ?, updated_at = ? WHERE id = ?")
                .bind(&next_name)
                .bind(&next_desc)
                .bind(&now)
                .bind(id)
                .execute(db)
                .await
                .map_err(|e| {
                    let msg = e.to_string();
                    if msg.contains("UNIQUE") {
                        format!("A secret named '{}' already exists", next_name)
                    } else {
                        msg
                    }
                })?;
        }

        query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets WHERE id = ?",
        )
        .bind(id)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())
    }

    pub async fn delete_secret(&self, db: &Db, id: &str) -> Result<(), String> {
        let existing: Option<(String,)> = query_as("SELECT name FROM secrets WHERE id = ?")
            .bind(id)
            .fetch_optional(db)
            .await
            .map_err(|e| e.to_string())?;

        query("DELETE FROM secrets WHERE id = ?")
            .bind(id)
            .execute(db)
            .await
            .map_err(|e| e.to_string())?;

        if let Some((name,)) = existing {
            let tool_key = secret_permission_tool_key(&name);
            query("DELETE FROM permission_rules WHERE tool_name = ? COLLATE NOCASE")
                .bind(&tool_key)
                .execute(db)
                .await
                .map_err(|e| e.to_string())?;
        }

        Ok(())
    }

    pub async fn get_secret_metadata_by_id(
        &self,
        db: &Db,
        id: &str,
    ) -> Result<Option<SecretMetadata>, String> {
        query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets WHERE id = ?",
        )
        .bind(id.trim())
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())
    }

    pub async fn get_secret_value_by_id(
        &self,
        db: &Db,
        id: &str,
    ) -> Result<Option<Zeroizing<String>>, String> {
        let row: Option<(Vec<u8>, Vec<u8>)> =
            query_as("SELECT ciphertext, nonce FROM secrets WHERE id = ?")
                .bind(id.trim())
                .fetch_optional(db)
                .await
                .map_err(|e| e.to_string())?;

        match row {
            Some((ciphertext, nonce)) => Ok(Some(self.decrypt(&ciphertext, &nonce).map_err(|e| {
                format!(
                    "{} for secret id '{}' (active key backend: {})",
                    e,
                    id.trim(),
                    self.source.label()
                )
            })?)),
            None => Ok(None),
        }
    }

    pub async fn get_secret_metadata_by_name(
        &self,
        db: &Db,
        name: &str,
    ) -> Result<Option<SecretMetadata>, String> {
        query_as::<_, SecretMetadata>(
            "SELECT id, name, description, created_at, updated_at FROM secrets WHERE name = ? COLLATE NOCASE",
        )
        .bind(name.trim())
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())
    }

    pub async fn get_secret_value_by_name(
        &self,
        db: &Db,
        name: &str,
    ) -> Result<Option<Zeroizing<String>>, String> {
        let row: Option<(Vec<u8>, Vec<u8>)> = query_as(
            "SELECT ciphertext, nonce FROM secrets WHERE name = ? COLLATE NOCASE",
        )
        .bind(name.trim())
        .fetch_optional(db)
        .await
        .map_err(|e| e.to_string())?;

        match row {
            Some((ciphertext, nonce)) => Ok(Some(self.decrypt(&ciphertext, &nonce).map_err(|e| {
                format!(
                    "{} for secret '{}' (active key backend: {})",
                    e,
                    name.trim(),
                    self.source.label()
                )
            })?)),
            None => Ok(None),
        }
    }

    pub async fn resolve_template(
        &self,
        db: &Db,
        input: &str,
    ) -> Result<(String, Vec<String>), String> {
        let mut out = String::with_capacity(input.len());
        let mut resolved_values = Vec::new();
        let mut rest = input;

        while let Some(start) = rest.find("{{secret:") {
            out.push_str(&rest[..start]);
            let after_prefix = &rest[start + "{{secret:".len()..];
            let Some(end) = after_prefix.find("}}") else {
                out.push_str(&rest[start..]);
                rest = "";
                break;
            };
            let secret_name = after_prefix[..end].trim();
            if secret_name.is_empty() {
                return Err("Empty secret reference '{{secret:}}' in configuration".to_string());
            }
            let secret_val = self
                .get_secret_value_by_name(db, secret_name)
                .await?
                .ok_or_else(|| format!("Referenced secret '{}' was not found in the vault", secret_name))?;
            out.push_str(&secret_val);
            resolved_values.push(secret_val.to_string());
            rest = &after_prefix[end + 2..];
        }
        out.push_str(rest);

        Ok((out, resolved_values))
    }

    pub async fn resolve_json_strings(
        &self,
        db: &Db,
        value: &Value,
    ) -> Result<(Value, Vec<String>), String> {
        let mut collected = Vec::new();
        let resolved = self.resolve_json_inner(db, value, &mut collected).await?;
        Ok((resolved, collected))
    }

    fn resolve_json_inner<'a>(
        &'a self,
        db: &'a Db,
        value: &'a Value,
        collected: &'a mut Vec<String>,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Value, String>> + Send + 'a>> {
        Box::pin(async move {
            match value {
                Value::String(s) => {
                    let (resolved, vals) = self.resolve_template(db, s).await?;
                    collected.extend(vals);
                    Ok(Value::String(resolved))
                }
                Value::Array(arr) => {
                    let mut out = Vec::with_capacity(arr.len());
                    for item in arr {
                        out.push(self.resolve_json_inner(db, item, collected).await?);
                    }
                    Ok(Value::Array(out))
                }
                Value::Object(map) => {
                    let mut out = serde_json::Map::with_capacity(map.len());
                    for (k, v) in map {
                        out.insert(k.clone(), self.resolve_json_inner(db, v, collected).await?);
                    }
                    Ok(Value::Object(out))
                }
                other => Ok(other.clone()),
            }
        })
    }
}

pub fn validate_secret_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Secret name cannot be empty".to_string());
    }
    if trimmed.len() > MAX_SECRET_NAME_LEN {
        return Err(format!(
            "Secret name cannot exceed {} characters",
            MAX_SECRET_NAME_LEN
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(
            "Secret name may only contain letters, numbers, dots (.), underscores (_), and hyphens (-)"
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

pub fn extract_secret_refs(input: &str) -> Vec<String> {
    let mut refs = Vec::new();
    let mut seen = HashSet::new();
    let mut rest = input;
    while let Some(start) = rest.find("{{secret:") {
        let after_prefix = &rest[start + "{{secret:".len()..];
        let Some(end) = after_prefix.find("}}") else {
            break;
        };
        let name = after_prefix[..end].trim();
        if !name.is_empty() {
            let key = name.to_ascii_lowercase();
            if seen.insert(key) {
                refs.push(name.to_string());
            }
        }
        rest = &after_prefix[end + 2..];
    }
    refs
}

pub fn redact_secrets(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_string();
    for secret in secrets {
        if !secret.is_empty() {
            out = out.replace(secret, "[REDACTED]");
        }
    }
    out
}

fn generate_random_key() -> [u8; 32] {
    let mut key = [0u8; 32];
    OsRng.fill_bytes(&mut key);
    key
}

fn decode_hex_key(raw: &str) -> Result<[u8; 32], String> {
    let bytes = hex::decode(raw).map_err(|e| format!("invalid hex: {}", e))?;
    if bytes.len() != 32 {
        return Err(format!("expected 32 bytes (64 hex chars), got {}", bytes.len()));
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes);
    Ok(key)
}
