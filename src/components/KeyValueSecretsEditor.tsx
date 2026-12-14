import { Lock, Plus, Trash2, Unlock } from "lucide-react";
import type { SecretSummary } from "../types";
import { upsertSecret } from "../api";
import SecretFieldInput, {
  extractSecretRef,
  sanitizeSecretName,
} from "./SecretFieldInput";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export interface KvSecretRow {
  key: string;
  value: string;
  isSecret: boolean;
  pendingSecret?: string;
}

export function kvObjectToRows(
  obj: unknown,
  defaultSecretKeys: string[] = [],
): KvSecretRow[] {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  const lowerDefaults = new Set(defaultSecretKeys.map((k) => k.toLowerCase()));
  return Object.entries(obj as Record<string, unknown>).map(([k, v]) => {
    const strVal = typeof v === "string" ? v : v == null ? "" : String(v);
    const hasSecretRef = extractSecretRef(strVal) !== null;
    const looksSensitive =
      lowerDefaults.has(k.toLowerCase()) ||
      /token|secret|key|password|auth/i.test(k);
    return {
      key: k,
      value: strVal,
      isSecret: hasSecretRef || looksSensitive,
      pendingSecret: "",
    };
  });
}

export async function resolveKvRowsToRecord(
  rows: KvSecretRow[],
  namePrefix: string,
): Promise<{ record: Record<string, string>; createdSecret: boolean }> {
  const record: Record<string, string> = {};
  let createdSecret = false;

  for (const row of rows) {
    const k = row.key.trim();
    if (!k) continue;

    if (row.isSecret && row.pendingSecret && !extractSecretRef(row.value)) {
      const secretName = sanitizeSecretName(`${namePrefix}-${k}`);
      await upsertSecret(secretName, row.pendingSecret);
      createdSecret = true;
      const prefix = k.toLowerCase() === "authorization" ? "Bearer " : "";
      record[k] = `${prefix}{{secret:${secretName}}}`;
    } else {
      record[k] = row.value;
    }
  }

  return { record, createdSecret };
}

interface KeyValueSecretsEditorProps {
  title: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  rows: KvSecretRow[];
  secrets: SecretSummary[];
  secretNamePrefix: string;
  onChange: (nextRows: KvSecretRow[]) => void;
  onSecretCreated?: () => Promise<void> | void;
}

export default function KeyValueSecretsEditor({
  title,
  keyPlaceholder = "KEY",
  valuePlaceholder = "Value",
  rows,
  secrets,
  secretNamePrefix,
  onChange,
  onSecretCreated,
}: KeyValueSecretsEditorProps) {
  const updateRow = (index: number, patch: Partial<KvSecretRow>) => {
    const next = rows.map((r, i) => (i === index ? { ...r, ...patch } : r));
    onChange(next);
  };

  const removeRow = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
  };

  const addRow = () => {
    onChange([
      ...rows,
      { key: "", value: "", isSecret: true, pendingSecret: "" },
    ]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-muted-foreground">
          {title}
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={addRow}
        >
          <Plus className="h-3 w-3 mr-1" />
          Add
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          None configured. Click Add to set {title.toLowerCase()} (plain or
          vault-backed secrets).
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, idx) => {
            const suggestedName = sanitizeSecretName(
              `${secretNamePrefix}-${row.key || `item-${idx + 1}`}`,
            );
            const prefix =
              row.key.trim().toLowerCase() === "authorization" ? "Bearer " : "";

            return (
              <div
                key={idx}
                className="rounded-md border border-border/60 bg-background/40 p-2 space-y-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label={`${title} key ${idx + 1}`}
                    className="h-8 text-xs font-mono flex-1"
                    placeholder={keyPlaceholder}
                    value={row.key}
                    onChange={(e) => updateRow(idx, { key: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant={row.isSecret ? "secondary" : "ghost"}
                    size="sm"
                    className="h-8 px-2 text-[11px] shrink-0"
                    title={
                      row.isSecret
                        ? "Stored in encrypted secrets vault"
                        : "Stored as plain config text"
                    }
                    onClick={() =>
                      updateRow(idx, {
                        isSecret: !row.isSecret,
                        pendingSecret: "",
                      })
                    }
                  >
                    {row.isSecret ? (
                      <>
                        <Lock className="h-3 w-3 mr-1 text-emerald-600 dark:text-emerald-400" />
                        Secret
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3 w-3 mr-1" />
                        Plain
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={`Remove ${title} row ${idx + 1}`}
                    onClick={() => removeRow(idx)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>

                {row.isSecret ? (
                  <SecretFieldInput
                    ariaLabel={`${title} secret value ${idx + 1}`}
                    value={row.value}
                    secrets={secrets}
                    suggestedName={suggestedName}
                    prefix={prefix}
                    placeholder="Enter secret value or pick from vault…"
                    pendingValue={row.pendingSecret ?? ""}
                    onPendingValueChange={(pendingSecret) =>
                      updateRow(idx, { pendingSecret })
                    }
                    onChange={(nextVal) =>
                      updateRow(idx, { value: nextVal, pendingSecret: "" })
                    }
                    onSecretCreated={onSecretCreated}
                  />
                ) : (
                  <Input
                    aria-label={`${title} value ${idx + 1}`}
                    className="h-8 text-xs font-mono"
                    placeholder={valuePlaceholder}
                    value={row.value}
                    onChange={(e) => updateRow(idx, { value: e.target.value })}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
