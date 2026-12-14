import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RotateCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  createSecret,
  deleteSecret,
  getSecretStoreInfo,
  listSecrets,
  updateSecret,
} from "../api";
import type { SecretStoreInfo, SecretSummary } from "../types";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function formatBackendLabel(backend: string): string {
  switch (backend) {
    case "os_keychain":
      return "OS Keychain (Master Key)";
    case "env":
      return "Environment Variable (HELIX_MASTER_KEY)";
    case "key_file":
      return "Master Key File (HELIX_MASTER_KEY_FILE)";
    case "local_key_file":
      return "Local Keyfile (helix.key)";
    case "ephemeral":
      return "Ephemeral Session Key";
    default:
      return backend;
  }
}

function normalizeSecretNameInput(raw: string): string {
  return raw
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9._-]/g, "");
}

function formatSecretTimestamp(secret: SecretSummary): string {
  const isRotated =
    secret.updated_at &&
    secret.created_at &&
    secret.updated_at !== secret.created_at;
  const dateStr = isRotated ? secret.updated_at : secret.created_at;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  const formatted = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return isRotated ? `Rotated ${formatted}` : `Added ${formatted}`;
}

export default function SecretsPanel() {
  const [secrets, setSecrets] = useState<SecretSummary[]>([]);
  const [storeInfo, setStoreInfo] = useState<SecretStoreInfo | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [showNewValue, setShowNewValue] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [rotateValue, setRotateValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [list, info] = await Promise.all([
        listSecrets(),
        getSecretStoreInfo().catch(() => null),
      ]);
      setSecrets(list);
      if (info) setStoreInfo(info);
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard?.writeText(token);
    } catch {
      // ignore clipboard errors in restricted environments
    }
    setCopiedToken(token);
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? null : prev));
    }, 1500);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Secret name is required.");
      return;
    }
    if (!value) {
      setError("Secret value is required.");
      return;
    }
    setIsSaving(true);
    try {
      await createSecret(name.trim(), value, description.trim() || undefined);
      setName("");
      setValue("");
      setDescription("");
      setShowNewValue(false);
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRotate = async (secret: SecretSummary) => {
    if (!rotateValue) return;
    setError(null);
    setIsSaving(true);
    try {
      await updateSecret(secret.id, { value: rotateValue });
      setRotatingId(null);
      setRotateValue("");
      await load();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const performDelete = async (secret: SecretSummary) => {
    setError(null);
    try {
      await deleteSecret(secret.id);
      if (rotatingId === secret.id) {
        setRotatingId(null);
        setRotateValue("");
      }
      if (confirmDeleteId === secret.id) {
        setConfirmDeleteId(null);
      }
      await load();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDeleteClick = (secret: SecretSummary) => {
    if (secret.used_by.length > 0) {
      setConfirmDeleteId((prev) => (prev === secret.id ? null : secret.id));
    } else {
      void performDelete(secret);
    }
  };

  const previewToken = name.trim() ? `{{secret:${name.trim()}}}` : "";

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 rounded-lg border border-border/70 bg-card/50 px-3.5 py-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h4 className="text-sm font-medium text-foreground">
              Encrypted Secrets Vault
            </h4>
          </div>
          <p className="text-xs text-muted-foreground">
            Secrets are encrypted at rest with AES-256-GCM and never returned
            after saving. Reference any secret in ACP or MCP configs as{" "}
            <code className="font-mono text-[11px] bg-muted px-1 py-0.5 rounded">
              {"{{secret:name}}"}
            </code>
            .
          </p>
        </div>
        {storeInfo && (
          <Badge variant="outline" className="text-[11px] shrink-0">
            {formatBackendLabel(storeInfo.backend)}
          </Badge>
        )}
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-border/70 bg-card/50 p-3.5 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-foreground">
          <KeyRound className="h-3.5 w-3.5 text-primary" />
          <span>Add Secret</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground block">
              Name
            </label>
            <Input
              aria-label="Secret Name"
              className="h-8 text-xs font-mono"
              placeholder="e.g. github-pat"
              value={name}
              onChange={(e) => setName(normalizeSecretNameInput(e.target.value))}
            />
            {previewToken && (
              <div className="flex items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-foreground">
                  {previewToken}
                </code>
                <button
                  type="button"
                  aria-label="Copy preview secret reference"
                  onClick={() => copyToken(previewToken)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent hover:text-foreground transition-colors"
                >
                  {copiedToken === previewToken ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground block">
              Description (optional)
            </label>
            <Input
              aria-label="Secret Description"
              className="h-8 text-xs"
              placeholder="e.g. GitHub MCP token"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground block">
            Secret Value
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Input
                type={showNewValue ? "text" : "password"}
                aria-label="Secret Value"
                className="h-8 text-xs font-mono pr-8"
                placeholder="Paste API key, token, or password…"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              <button
                type="button"
                aria-label={
                  showNewValue ? "Hide secret value" : "Show secret value"
                }
                onClick={() => setShowNewValue((s) => !s)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors"
              >
                {showNewValue ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
            <Button type="submit" size="sm" className="h-8" disabled={isSaving}>
              <Plus className="h-3.5 w-3.5 mr-1" />
              {isSaving ? "Saving…" : "Add Secret"}
            </Button>
          </div>
        </div>

        {error && <p className="text-xs text-destructive">{error}</p>}
      </form>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Stored Secrets ({secrets.length})
          </h4>
        </div>

        {secrets.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            No secrets stored yet. Add one above or enter credentials directly
            in an ACP or MCP server form.
          </div>
        ) : (
          <div className="space-y-2">
            {secrets.map((secret) => {
              const refToken = `{{secret:${secret.name}}}`;
              const timestamp = formatSecretTimestamp(secret);
              const isConfirmingDelete = confirmDeleteId === secret.id;

              return (
                <div
                  key={secret.id}
                  className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {secret.name}
                        </span>
                        {timestamp && (
                          <span className="text-[11px] text-muted-foreground">
                            {timestamp}
                          </span>
                        )}
                      </div>
                      {secret.description && (
                        <p className="text-xs text-muted-foreground">
                          {secret.description}
                        </p>
                      )}
                      {secret.used_by.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          <span className="text-[11px] text-muted-foreground">
                            Used by:
                          </span>
                          {secret.used_by.map((u) => (
                            <Badge
                              key={u}
                              variant="secondary"
                              className="text-[10px]"
                            >
                              {u}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        aria-label={`Copy ${refToken}`}
                        title={`Copy ${refToken}`}
                        onClick={() => copyToken(refToken)}
                      >
                        {copiedToken === refToken ? (
                          <>
                            <Check className="h-3 w-3 mr-1 text-emerald-500" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 mr-1" />
                            Copy ref
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        aria-label={`Rotate ${secret.name}`}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          if (rotatingId === secret.id) {
                            setRotatingId(null);
                            setRotateValue("");
                          } else {
                            setRotatingId(secret.id);
                            setRotateValue("");
                          }
                        }}
                      >
                        <RotateCw className="h-3 w-3 mr-1" />
                        Rotate
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Delete ${secret.name}`}
                        onClick={() => handleDeleteClick(secret)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {isConfirmingDelete && (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs">
                      <div className="flex items-center gap-1.5 text-destructive min-w-0">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          Referenced by {secret.used_by.join(", ")}. Delete anyway?
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => performDelete(secret)}
                        >
                          Confirm delete
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {rotatingId === secret.id && (
                    <div className="flex items-center gap-2 pt-1 border-t border-border/50">
                      <Input
                        type="password"
                        aria-label={`New value for ${secret.name}`}
                        className="h-8 text-xs font-mono flex-1"
                        placeholder={`Enter new value for ${secret.name}…`}
                        value={rotateValue}
                        onChange={(e) => setRotateValue(e.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={!rotateValue || isSaving}
                        onClick={() => handleRotate(secret)}
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => {
                          setRotatingId(null);
                          setRotateValue("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
