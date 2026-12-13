import { useState } from "react";
import { Keyboard, MessageSquare, Palette, RotateCcw, Settings, X } from "lucide-react";
import type { AppSettings } from "../settings";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

type SettingsTab = "chat" | "appearance" | "shortcuts";

interface SettingsModalProps {
  settings: AppSettings;
  darkMode: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onToggleDarkMode: () => void;
  onClose: () => void;
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
}: ToggleRowProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 rounded-lg border border-border/70 bg-card/50 px-3.5 py-3",
        disabled && "opacity-50",
      )}
    >
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={id} className="block text-sm font-medium text-foreground cursor-pointer">
          {label}
        </label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:cursor-not-allowed",
          checked
            ? "bg-primary border-primary"
            : "bg-muted border-border",
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-background shadow-sm transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
    </div>
  );
}

const SHORTCUTS: Array<{ keys: string; description: string }> = [
  { keys: "Ctrl+K", description: "Open command palette / search" },
  { keys: "Ctrl+,", description: "Open Settings" },
  { keys: "Enter", description: "Send message" },
  { keys: "Shift+Enter", description: "Insert new line in message" },
  { keys: "/", description: "Trigger slash command picker" },
  { keys: "@", description: "Mention workspace files" },
];

export default function SettingsModal({
  settings,
  darkMode,
  onUpdateSettings,
  onResetSettings,
  onToggleDarkMode,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("chat");

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof MessageSquare }> = [
    { id: "chat", label: "Chat", icon: MessageSquare },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div className="w-full max-w-2xl h-[560px] max-h-[85vh] rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/60">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Settings</h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close settings"
            onClick={onClose}
            className="h-7 w-7"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
          <nav
            role="tablist"
            aria-label="Settings sections"
            className="w-full sm:w-44 shrink-0 border-b sm:border-b-0 sm:border-r border-border bg-muted/20 p-2 flex sm:flex-col gap-1"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors text-left cursor-pointer",
                    selected
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 overflow-auto p-4 space-y-3">
            {activeTab === "chat" && (
              <div className="space-y-2.5">
                <div className="mb-1">
                  <h3 className="text-sm font-semibold">Chat Window</h3>
                  <p className="text-xs text-muted-foreground">
                    Customize what is displayed in chat sessions.
                  </p>
                </div>

                <ToggleRow
                  id="setting-show-thinking"
                  label="Show thinking process"
                  description="Display collapsible agent reasoning blocks while streaming."
                  checked={settings.showThinking}
                  onChange={(v) => onUpdateSettings({ showThinking: v })}
                />
                <ToggleRow
                  id="setting-show-tool-calls"
                  label="Show tool call feedback"
                  description="Display tool call cards during turns and in chat history."
                  checked={settings.showToolCalls}
                  onChange={(v) => onUpdateSettings({ showToolCalls: v })}
                />
                <ToggleRow
                  id="setting-show-file-diffs"
                  label="Show file diffs"
                  description="Display per-turn Files changed cards and diff review (works in git repos and plain folders)."
                  checked={settings.showFileDiffs}
                  onChange={(v) => onUpdateSettings({ showFileDiffs: v })}
                />
                <ToggleRow
                  id="setting-expand-file-diffs"
                  label="Expand file diffs by default"
                  description="Automatically expand file change lists instead of starting collapsed."
                  checked={settings.expandFileDiffsByDefault}
                  disabled={!settings.showFileDiffs}
                  onChange={(v) =>
                    onUpdateSettings({ expandFileDiffsByDefault: v })
                  }
                />
                <ToggleRow
                  id="setting-auto-scroll"
                  label="Auto-scroll chat"
                  description="Scroll to the latest message automatically as responses stream."
                  checked={settings.autoScrollChat}
                  onChange={(v) => onUpdateSettings({ autoScrollChat: v })}
                />
                <ToggleRow
                  id="setting-compact-messages"
                  label="Compact chat density"
                  description="Use tighter padding and spacing in chat windows (useful for tiled layouts)."
                  checked={settings.compactMessages}
                  onChange={(v) => onUpdateSettings({ compactMessages: v })}
                />
              </div>
            )}

            {activeTab === "appearance" && (
              <div className="space-y-2.5">
                <div className="mb-1">
                  <h3 className="text-sm font-semibold">Appearance</h3>
                  <p className="text-xs text-muted-foreground">
                    Customize the look and theme of Helix.
                  </p>
                </div>
                <ToggleRow
                  id="setting-dark-mode"
                  label="Dark theme"
                  description="Use dark colors across the workspace and chrome."
                  checked={darkMode}
                  onChange={() => onToggleDarkMode()}
                />
              </div>
            )}

            {activeTab === "shortcuts" && (
              <div className="space-y-2.5">
                <div className="mb-1">
                  <h3 className="text-sm font-semibold">Keyboard Shortcuts</h3>
                  <p className="text-xs text-muted-foreground">
                    Quick navigation and editing shortcuts.
                  </p>
                </div>
                <div className="rounded-lg border border-border/70 divide-y divide-border/60">
                  {SHORTCUTS.map((item) => (
                    <div
                      key={item.keys}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <span className="text-foreground">{item.description}</span>
                      <kbd className="px-2 py-0.5 rounded border border-border bg-muted font-mono text-[11px] text-muted-foreground shrink-0">
                        {item.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-border bg-card/40">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onResetSettings}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to defaults
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
