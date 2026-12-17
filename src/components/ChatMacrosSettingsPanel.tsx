import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, Zap } from "lucide-react";
import type { ChatMacro } from "../types";
import {
  createChatMacro,
  deleteChatMacro,
  listChatMacros,
  updateChatMacro,
} from "../api";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export const CHAT_MACROS_CHANGED_EVENT = "helix:chat-macros-changed";

export function notifyChatMacrosChanged() {
  window.dispatchEvent(new CustomEvent(CHAT_MACROS_CHANGED_EVENT));
}

export default function ChatMacrosSettingsPanel() {
  const [macros, setMacros] = useState<ChatMacro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [trigger, setTrigger] = useState("");
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listChatMacros();
      setMacros(list);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setTrigger("");
    setDescription("");
    setTemplate("");
    setError(null);
  };

  const startEdit = (macro: ChatMacro) => {
    setEditingId(macro.id);
    setTrigger(macro.trigger);
    setDescription(macro.description);
    setTemplate(macro.template);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trigger.trim() || !template.trim()) {
      setError("Trigger and macro text are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        await updateChatMacro(editingId, trigger, description, template);
      } else {
        await createChatMacro(trigger, description, template);
      }
      resetForm();
      await load();
      notifyChatMacrosChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (macro: ChatMacro) => {
    setError(null);
    try {
      await deleteChatMacro(macro.id);
      if (editingId === macro.id) resetForm();
      await load();
      notifyChatMacrosChanged();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Global Chat Macros</h3>
        <p className="text-xs text-muted-foreground">
          Define reusable shortcuts you can type in any chat using{" "}
          <code className="px-1 py-0.5 rounded bg-muted font-mono text-[11px]">
            !trigger
          </code>
          . Use{" "}
          <code className="px-1 py-0.5 rounded bg-muted font-mono text-[11px]">
            {"{{args}}"}
          </code>{" "}
          to insert optional arguments (e.g.{" "}
          <code className="font-mono text-[11px]">!release v0.1.46</code>).
        </p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2.5"
      >
        <div className="text-xs font-medium flex items-center justify-between">
          <span>{editingId ? "Edit Macro" : "New Macro"}</span>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              Cancel edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label
              htmlFor="macro-trigger-input"
              className="block text-[11px] text-muted-foreground mb-1"
            >
              Trigger
            </label>
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">
                !
              </span>
              <Input
                id="macro-trigger-input"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value)}
                placeholder="mergerelease"
                className="pl-6 h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="macro-description-input"
              className="block text-[11px] text-muted-foreground mb-1"
            >
              Description (optional)
            </label>
            <Input
              id="macro-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Commit, merge, and tag a release"
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="macro-template-input"
            className="block text-[11px] text-muted-foreground mb-1"
          >
            Expanded Message
          </label>
          <textarea
            id="macro-template-input"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="commit merge and tag for release"
            rows={3}
            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-y"
          />
        </div>

        {error && (
          <div className="text-xs text-destructive" role="alert">
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={saving} className="h-7 text-xs gap-1">
            <Plus className="h-3.5 w-3.5" />
            {editingId ? "Save Changes" : "Add Macro"}
          </Button>
        </div>
      </form>

      <div className="space-y-1.5">
        {loading ? (
          <div className="text-xs text-muted-foreground py-4 text-center">
            Loading macros...
          </div>
        ) : macros.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/70 py-6 px-4 text-center text-xs text-muted-foreground">
            <Zap className="h-4 w-4 mx-auto mb-1.5 opacity-60" />
            No global macros yet. Add one above and type{" "}
            <code className="font-mono">!</code> in any chat to use it.
          </div>
        ) : (
          macros.map((macro) => (
            <div
              key={macro.id}
              className="rounded-lg border border-border/70 bg-card/60 px-3 py-2 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-semibold text-primary">
                    !{macro.trigger}
                  </span>
                  {macro.description && (
                    <span className="text-xs text-muted-foreground">
                      {macro.description}
                    </span>
                  )}
                </div>
                <p className="text-xs text-foreground/90 whitespace-pre-wrap break-words line-clamp-3">
                  {macro.template}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Edit !${macro.trigger}`}
                  onClick={() => startEdit(macro)}
                  className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete !${macro.trigger}`}
                  onClick={() => void handleDelete(macro)}
                  className="p-1.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
