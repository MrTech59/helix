import { useEffect, useRef, useState } from "react";
import { ChevronDown, KeyRound, Lock, Plus, RotateCw, X } from "lucide-react";
import type { SecretSummary } from "../types";
import { upsertSecret } from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

export interface ParsedSecretRef {
  prefix: string;
  secretName: string;
  suffix: string;
}

export function extractSecretRef(value: string): ParsedSecretRef | null {
  const match = value.match(/^(.*?)\{\{secret:([A-Za-z0-9._-]+)\}\}(.*)$/);
  if (!match) return null;
  return {
    prefix: match[1] ?? "",
    secretName: match[2],
    suffix: match[3] ?? "",
  };
}

export function sanitizeSecretName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "secret";
}

interface SecretFieldInputProps {
  label?: string;
  ariaLabel?: string;
  value: string;
  secrets: SecretSummary[];
  suggestedName: string;
  placeholder?: string;
  multiline?: boolean;
  prefix?: string;
  pendingValue?: string;
  onPendingValueChange?: (raw: string) => void;
  onChange: (nextValue: string) => void;
  onSecretCreated?: () => Promise<void> | void;
}

export default function SecretFieldInput({
  label,
  ariaLabel,
  value,
  secrets,
  suggestedName,
  placeholder = "Enter secret value…",
  multiline = false,
  prefix = "",
  pendingValue,
  onPendingValueChange,
  onChange,
  onSecretCreated,
}: SecretFieldInputProps) {
  const parsed = extractSecretRef(value);
  const [localDraft, setLocalDraft] = useState("");
  const [customName, setCustomName] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [rotateDraft, setRotateDraft] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const draft = pendingValue !== undefined ? pendingValue : localDraft;
  const setDraft = (next: string) => {
    if (onPendingValueChange) {
      onPendingValueChange(next);
    } else {
      setLocalDraft(next);
    }
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const effectivePrefix = parsed ? parsed.prefix : prefix;
  const effectiveName = sanitizeSecretName(customName.trim() || suggestedName);

  const handleSaveInline = async () => {
    if (!draft) return;
    setError(null);
    setIsSaving(true);
    try {
      await upsertSecret(effectiveName, draft);
      onChange(`${effectivePrefix}{{secret:${effectiveName}}}`);
      setDraft("");
      setCustomName("");
      setMenuOpen(false);
      await onSecretCreated?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRotate = async () => {
    if (!parsed || !rotateDraft) return;
    setError(null);
    setIsSaving(true);
    try {
      await upsertSecret(parsed.secretName, rotateDraft);
      setRotateDraft("");
      setIsRotating(false);
      await onSecretCreated?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePickExisting = (secretName: string) => {
    if (!secretName) return;
    onChange(`${effectivePrefix}{{secret:${secretName}}}`);
    setDraft("");
    setMenuOpen(false);
    setIsRotating(false);
  };

  return (
    <div className="space-y-1">
      {label && (
        <label className="text-xs font-medium text-muted-foreground block">
          {label}
        </label>
      )}

      {parsed ? (
        <div className="space-y-1.5">
          <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 text-xs">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span
                className="font-mono truncate text-foreground"
                title={`${parsed.prefix}${parsed.secretName}`}
              >
                {parsed.prefix}
                {parsed.secretName}
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={`Rotate ${parsed.secretName}`}
                title="Rotate secret value"
                onClick={() => {
                  setIsRotating((r) => !r);
                  setRotateDraft("");
                }}
              >
                <RotateCw className="h-3 w-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={`Clear ${label ?? "secret"}`}
                title="Unlink secret"
                onClick={() => {
                  onChange("");
                  setDraft("");
                  setIsRotating(false);
                }}
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {isRotating && (
            <div className="flex items-start gap-1.5">
              {multiline ? (
                <Textarea
                  aria-label={`New value for ${parsed.secretName}`}
                  className="text-xs font-mono flex-1 min-h-[72px]"
                  rows={3}
                  placeholder={`New value for ${parsed.secretName}…`}
                  value={rotateDraft}
                  onChange={(e) => setRotateDraft(e.target.value)}
                />
              ) : (
                <Input
                  type="password"
                  aria-label={`New value for ${parsed.secretName}`}
                  className="h-8 text-xs font-mono flex-1"
                  placeholder={`New value for ${parsed.secretName}…`}
                  value={rotateDraft}
                  onChange={(e) => setRotateDraft(e.target.value)}
                />
              )}
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                disabled={!rotateDraft || isSaving}
                onClick={handleRotate}
              >
                {isSaving ? "Saving…" : "Save"}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className={multiline ? "flex items-start gap-1.5" : "flex items-center gap-1.5"}>
            {multiline ? (
              <Textarea
                ref={textareaRef}
                aria-label={ariaLabel ?? label ?? "Secret value"}
                className="text-xs font-mono flex-1 min-h-[72px]"
                rows={3}
                placeholder={placeholder}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            ) : (
              <Input
                ref={inputRef}
                type="password"
                aria-label={ariaLabel ?? label ?? "Secret value"}
                className="h-9 text-xs font-mono flex-1"
                placeholder={placeholder}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
            )}
            {draft && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-9 text-xs shrink-0"
                disabled={isSaving}
                onClick={handleSaveInline}
              >
                <KeyRound className="h-3 w-3 mr-1" />
                {isSaving ? "Saving…" : "Save to Vault"}
              </Button>
            )}
            {secrets.length > 0 && (
              <div className="relative shrink-0" ref={menuRef}>
                <button
                  type="button"
                  aria-label={`Select existing secret for ${label ?? ariaLabel ?? "field"}`}
                  aria-expanded={menuOpen}
                  aria-haspopup="listbox"
                  onClick={() => setMenuOpen((o) => !o)}
                  className="inline-flex h-9 items-center justify-between gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs text-foreground hover:bg-accent/60 transition-colors"
                >
                  <span className="truncate max-w-[110px]">Use existing…</span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                </button>
                {menuOpen && (
                  <div
                    role="listbox"
                    aria-label={`Secrets for ${label ?? "field"}`}
                    className="absolute right-0 mt-1 w-56 rounded-md border border-border bg-card text-card-foreground shadow-lg z-50 py-1 max-h-56 overflow-y-auto"
                  >
                    {secrets.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        role="option"
                        aria-selected={false}
                        onClick={() => handlePickExisting(s.name)}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-left hover:bg-accent hover:text-accent-foreground transition-colors"
                      >
                        <Lock className="h-3 w-3 text-emerald-500 shrink-0" />
                        <span className="font-mono truncate">{s.name}</span>
                      </button>
                    ))}
                    <div className="my-1 border-t border-border/70" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        if (multiline) {
                          textareaRef.current?.focus();
                        } else {
                          inputRef.current?.focus();
                        }
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-left text-primary hover:bg-accent transition-colors"
                    >
                      <Plus className="h-3 w-3 shrink-0" />
                      <span>Create new secret…</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          {draft && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>Vault name:</span>
              <Input
                aria-label="Vault secret name"
                className="h-6 text-[11px] font-mono w-48 px-1.5"
                placeholder={sanitizeSecretName(suggestedName)}
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
              <span className="truncate">
                (auto-saved as{" "}
                <code className="font-mono">{`{{secret:${effectiveName}}}`}</code>
                )
              </span>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}
