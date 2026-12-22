import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Pencil, Plus, Tag as TagIcon, Trash2, X } from "lucide-react";
import type { Tag } from "../types";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export const TAG_COLOR_SWATCHES = [
  "#3b82f6", // Blue
  "#10b981", // Emerald
  "#f59e0b", // Amber
  "#ef4444", // Red
  "#8b5cf6", // Violet
  "#ec4899", // Pink
  "#06b6d4", // Cyan
  "#f97316", // Orange
  "#84cc16", // Lime
  "#64748b", // Slate
];

interface TagManagerModalProps {
  tags: Tag[];
  onCreateTag: (name: string, color: string) => Promise<Tag>;
  onUpdateTag: (id: string, name: string, color: string) => Promise<Tag>;
  onDeleteTag: (id: string) => Promise<void>;
  onClose: () => void;
}

export default function TagManagerModal({
  tags,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  onClose,
}: TagManagerModalProps) {
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState(TAG_COLOR_SWATCHES[0]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showForm) {
          setShowForm(false);
          setEditingTag(null);
          setError(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, showForm]);

  const openCreateForm = () => {
    setEditingTag(null);
    setName("");
    setColor(TAG_COLOR_SWATCHES[tags.length % TAG_COLOR_SWATCHES.length]);
    setError(null);
    setShowForm(true);
  };

  const openEditForm = (tag: Tag) => {
    setEditingTag(tag);
    setName(tag.name);
    setColor(tag.color);
    setError(null);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Tag name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editingTag) {
        await onUpdateTag(editingTag.id, trimmed, color);
      } else {
        await onCreateTag(trimmed, color);
      }
      setShowForm(false);
      setEditingTag(null);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tag: Tag) => {
    setDeletingId(tag.id);
    setError(null);
    try {
      await onDeleteTag(tag.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingId(null);
    }
  };

  const content = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manage conversation tags"
        className="w-full max-w-md rounded-xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 min-w-0">
            <TagIcon className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-semibold truncate">
              Conversation Tags
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {!showForm && (
              <Button
                type="button"
                size="sm"
                onClick={openCreateForm}
                className="h-7 px-2.5 text-xs gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                New tag
              </Button>
            )}
            <button
              type="button"
              aria-label="Close tag manager"
              onClick={onClose}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          {showForm ? (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="tag-name-input"
                  className="text-xs font-medium text-foreground"
                >
                  {editingTag ? "Edit tag name" : "Tag name"}
                </label>
                <Input
                  id="tag-name-input"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Bug, Architecture, Urgent"
                  maxLength={40}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-foreground block">
                  Color
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {TAG_COLOR_SWATCHES.map((swatch) => {
                    const selected =
                      color.toLowerCase() === swatch.toLowerCase();
                    return (
                      <button
                        key={swatch}
                        type="button"
                        aria-label={`Select color ${swatch}`}
                        aria-pressed={selected}
                        onClick={() => setColor(swatch)}
                        className={cn(
                          "h-6 w-6 rounded-full inline-flex items-center justify-center transition-transform cursor-pointer border",
                          selected
                            ? "scale-110 ring-2 ring-offset-2 ring-offset-card ring-primary border-white/60"
                            : "border-black/15 hover:scale-105",
                        )}
                        style={{ backgroundColor: swatch }}
                      >
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-white drop-shadow-xs" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-muted-foreground">
                  Preview:
                </span>
                <span
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                  style={{
                    backgroundColor: `${color}1f`,
                    borderColor: `${color}55`,
                    color,
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  {name.trim() || "Tag preview"}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowForm(false);
                    setEditingTag(null);
                    setError(null);
                  }}
                  className="h-7 px-2.5 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving || !name.trim()}
                  className="h-7 px-3 text-xs"
                >
                  {saving
                    ? "Saving..."
                    : editingTag
                      ? "Save changes"
                      : "Create tag"}
                </Button>
              </div>
            </form>
          ) : tags.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <TagIcon className="h-7 w-7 mx-auto text-muted-foreground/50" />
              <p className="text-xs text-muted-foreground">
                No conversation tags yet. Create color-coded tags to organize
                and filter project chats and Quick Chats.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={openCreateForm}
                className="h-7 px-3 text-xs gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                Create your first tag
              </Button>
            </div>
          ) : (
            <div className="space-y-1.5">
              {tags.map((tag) => (
                <div
                  key={tag.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-border/70 bg-muted/20"
                >
                  <span
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border truncate"
                    style={{
                      backgroundColor: `${tag.color}1f`,
                      borderColor: `${tag.color}55`,
                      color: tag.color,
                    }}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate">{tag.name}</span>
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Edit tag ${tag.name}`}
                      onClick={() => openEditForm(tag)}
                      className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete tag ${tag.name}`}
                      disabled={deletingId === tag.id}
                      onClick={() => void handleDelete(tag)}
                      className="p-1 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}
