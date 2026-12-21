import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bookmark,
  Check,
  ChevronDown,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { PrFilterPreset, PrFilterState } from "../../types";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { cn } from "../../lib/utils";
import {
  prFiltersEqual,
  summarizePrFilterState,
  type PrFilterViewMode,
} from "./prFilterPresets";

export interface PrFilterPresetsMenuProps {
  mode: PrFilterViewMode;
  presets: PrFilterPreset[];
  activePresetId: string | null;
  currentFilters: PrFilterState;
  projectNameById?: ReadonlyMap<string, string> | Record<string, string>;
  disabled?: boolean;
  onApplyPreset: (preset: PrFilterPreset) => void;
  onCreatePreset: (
    name: string,
    filters: PrFilterState,
  ) => Promise<PrFilterPreset | void>;
  onUpdatePreset: (
    id: string,
    name: string,
    filters: PrFilterState,
  ) => Promise<PrFilterPreset | void>;
  onDeletePreset: (id: string) => Promise<void>;
}

type ModalState =
  | { kind: "closed" }
  | { kind: "create" }
  | { kind: "rename"; preset: PrFilterPreset };

const MAX_PRESET_NAME_LENGTH = 80;

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

export default function PrFilterPresetsMenu({
  mode,
  presets,
  activePresetId,
  currentFilters,
  projectNameById,
  disabled = false,
  onApplyPreset,
  onCreatePreset,
  onUpdatePreset,
  onDeletePreset,
}: PrFilterPresetsMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [updatingActive, setUpdatingActive] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState>({ kind: "closed" });
  const [nameInput, setNameInput] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [submittingModal, setSubmittingModal] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === activePresetId) ?? null,
    [presets, activePresetId],
  );

  const isModified = useMemo(() => {
    if (!activePreset) return false;
    return !prFiltersEqual(currentFilters, activePreset.filters, mode);
  }, [activePreset, currentFilters, mode]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
        setConfirmDeleteId(null);
        setMenuError(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuOpen(false);
        setConfirmDeleteId(null);
        setMenuError(null);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  // Close modal on Escape
  useEffect(() => {
    if (modal.kind === "closed") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingModal) {
        event.stopPropagation();
        setModal({ kind: "closed" });
        setModalError(null);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [modal.kind, submittingModal]);

  const openCreateModal = () => {
    setMenuOpen(false);
    setConfirmDeleteId(null);
    setMenuError(null);
    setNameInput("");
    setModalError(null);
    setModal({ kind: "create" });
  };

  const openRenameModal = (preset: PrFilterPreset) => {
    setMenuOpen(false);
    setConfirmDeleteId(null);
    setMenuError(null);
    setNameInput(preset.name);
    setModalError(null);
    setModal({ kind: "rename", preset });
  };

  const closeModal = () => {
    if (submittingModal) return;
    setModal({ kind: "closed" });
    setModalError(null);
  };

  const handleApply = (preset: PrFilterPreset) => {
    setMenuOpen(false);
    setConfirmDeleteId(null);
    setMenuError(null);
    onApplyPreset(preset);
  };

  const handleUpdateActive = async () => {
    if (!activePreset || updatingActive) return;
    setUpdatingActive(true);
    setMenuError(null);
    try {
      await onUpdatePreset(activePreset.id, activePreset.name, currentFilters);
      setMenuOpen(false);
    } catch (err) {
      setMenuError(formatErrorMessage(err));
    } finally {
      setUpdatingActive(false);
    }
  };

  const handleConfirmDelete = async (presetId: string) => {
    if (deletingId) return;
    setDeletingId(presetId);
    setMenuError(null);
    try {
      await onDeletePreset(presetId);
      setConfirmDeleteId(null);
    } catch (err) {
      setMenuError(formatErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingModal || modal.kind === "closed") return;

    const trimmed = nameInput.trim();
    if (!trimmed) {
      setModalError("Preset name is required.");
      return;
    }
    if (trimmed.length > MAX_PRESET_NAME_LENGTH) {
      setModalError(
        `Preset name must be ${MAX_PRESET_NAME_LENGTH} characters or fewer.`,
      );
      return;
    }

    setSubmittingModal(true);
    setModalError(null);
    try {
      if (modal.kind === "create") {
        await onCreatePreset(trimmed, currentFilters);
      } else {
        await onUpdatePreset(modal.preset.id, trimmed, modal.preset.filters);
      }
      setModal({ kind: "closed" });
      setNameInput("");
    } catch (err) {
      setModalError(formatErrorMessage(err));
    } finally {
      setSubmittingModal(false);
    }
  };

  const previewSummary = useMemo(() => {
    if (modal.kind === "closed") return [];
    const targetFilters =
      modal.kind === "rename" ? modal.preset.filters : currentFilters;
    return summarizePrFilterState(targetFilters, mode, projectNameById);
  }, [modal, currentFilters, mode, projectNameById]);

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={
          activePreset
            ? isModified
              ? `Preset ${activePreset.name} (modified)`
              : `Preset ${activePreset.name}`
            : "Presets"
        }
        onClick={() => {
          setMenuOpen((prev) => !prev);
          setConfirmDeleteId(null);
          setMenuError(null);
        }}
        className={cn(
          "h-8 px-2.5 text-xs gap-1.5 font-normal",
          activePreset && "border-primary/40 bg-primary/5",
        )}
      >
        <Bookmark
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            activePreset ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span className="truncate max-w-[140px]">
          {activePreset ? activePreset.name : "Presets"}
        </span>
        {isModified && (
          <span
            aria-label="Modified"
            title="Current view has unsaved changes from preset"
            className="text-amber-500 font-bold leading-none"
          >
            •
          </span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
      </Button>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Filter presets"
          className="absolute right-0 top-full mt-1 z-50 w-72 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden"
        >
          {menuError && (
            <div className="px-3 py-2 text-[11px] text-destructive bg-destructive/10 border-b border-destructive/20">
              {menuError}
            </div>
          )}

          {presets.length === 0 ? (
            <div className="px-3 py-4 text-center space-y-1">
              <p className="text-xs font-medium text-foreground">
                No saved presets yet
              </p>
              <p className="text-[11px] text-muted-foreground">
                Save your current filters and view layout for quick switching.
              </p>
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto py-1">
              {presets.map((preset) => {
                const isActive = preset.id === activePresetId;
                const isConfirming = confirmDeleteId === preset.id;
                const isDeleting = deletingId === preset.id;

                return (
                  <div
                    key={preset.id}
                    className={cn(
                      "group flex items-center gap-1 px-2 py-1 text-xs hover:bg-accent/60 transition-colors",
                      isActive && "bg-accent/40",
                    )}
                  >
                    {isConfirming ? (
                      <div className="flex items-center justify-between gap-2 w-full py-0.5 px-1">
                        <span className="text-[11px] text-destructive truncate">
                          Delete &ldquo;{preset.name}&rdquo;?
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => void handleConfirmDelete(preset.id)}
                            className="h-6 px-2 text-[11px]"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "Delete"
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-6 px-1.5 text-[11px]"
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleApply(preset)}
                          className="flex items-center gap-2 flex-1 min-w-0 text-left px-1 py-0.5 rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        >
                          <Check
                            className={cn(
                              "h-3.5 w-3.5 shrink-0",
                              isActive
                                ? "text-primary opacity-100"
                                : "opacity-0",
                            )}
                          />
                          <span className="truncate font-medium">
                            {preset.name}
                          </span>
                          {isActive && isModified && (
                            <span className="text-[10px] text-amber-600 dark:text-amber-400 shrink-0">
                              modified
                            </span>
                          )}
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            aria-label={`Rename ${preset.name}`}
                            title={`Rename ${preset.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openRenameModal(preset);
                            }}
                            className="p-1 rounded hover:bg-background/80 text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${preset.name}`}
                            title={`Delete ${preset.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(preset.id);
                              setMenuError(null);
                            }}
                            className="p-1 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="border-t border-border p-1.5 space-y-1 bg-card/40">
            {activePreset && isModified && (
              <button
                type="button"
                role="menuitem"
                disabled={updatingActive}
                onClick={() => void handleUpdateActive()}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 transition-colors disabled:opacity-50"
              >
                {updatingActive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  Update &ldquo;{activePreset.name}&rdquo;
                </span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={openCreateModal}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs font-medium text-foreground hover:bg-accent transition-colors"
            >
              <Plus className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>Save current view…</span>
            </button>
          </div>
        </div>
      )}

      {modal.kind !== "closed" &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
            role="dialog"
            aria-modal="true"
            aria-label={
              modal.kind === "create"
                ? "Save Filter Preset"
                : "Rename Filter Preset"
            }
            onClick={(e) => {
              if (e.target === e.currentTarget) closeModal();
            }}
          >
            <form
              onSubmit={(e) => void handleModalSubmit(e)}
              className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border bg-card/60">
                <div className="flex items-center gap-2 min-w-0">
                  <Bookmark className="h-4 w-4 text-primary shrink-0" />
                  <h2 className="text-sm font-semibold text-foreground truncate">
                    {modal.kind === "create"
                      ? "Save Filter Preset"
                      : "Rename Filter Preset"}
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close preset modal"
                  disabled={submittingModal}
                  onClick={closeModal}
                  className="h-7 w-7"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="p-4 space-y-3">
                {modalError && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
                  >
                    {modalError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="pr-filter-preset-name"
                    className="block text-[11px] font-medium text-muted-foreground"
                  >
                    Preset name
                  </label>
                  <Input
                    id="pr-filter-preset-name"
                    autoFocus
                    maxLength={MAX_PRESET_NAME_LENGTH}
                    placeholder="e.g. Failing CI to review"
                    value={nameInput}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (modalError) setModalError(null);
                    }}
                    disabled={submittingModal}
                    className="h-8 text-xs"
                  />
                </div>

                {previewSummary.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {modal.kind === "create"
                        ? "Included filters & layout"
                        : "Saved filters & layout"}
                    </p>
                    <div className="flex flex-wrap gap-1.5 rounded-md border border-border/70 bg-muted/30 p-2">
                      {previewSummary.map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center rounded bg-background/80 border border-border/70 px-1.5 py-0.5 text-[11px] text-foreground"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-border bg-card/40">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={submittingModal}
                  onClick={closeModal}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submittingModal}
                  className="h-8 text-xs gap-1.5"
                >
                  {submittingModal && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {modal.kind === "create" ? "Save Preset" : "Rename Preset"}
                </Button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </div>
  );
}
