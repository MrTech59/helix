import { useEffect, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  Columns2,
  Download,
  LayoutGrid,
  Minus,
  Search,
  Square,
  X,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriEnv } from "../backend";
import type { UpdateInfo } from "../updater";
import { formatShortcut } from "../utils/platform";
import { Button } from "./ui/button";

export type LayoutMode = "single" | "split" | "grid";

interface TitleBarProps {
  showWorkspaceControls?: boolean;
  layoutMode?: LayoutMode;
  onChangeLayoutMode?: (mode: LayoutMode) => void;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  onOpenCommandPalette?: () => void;
  availableUpdate?: UpdateInfo | null;
  isInstallingUpdate?: boolean;
  updateProgress?: number | null;
  onInstallUpdate?: () => void;
  canInstallPwa?: boolean;
  onInstallPwa?: () => void;
}

function SidebarToggleIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      data-sidebar-icon-state={open ? "open" : "closed"}
    >
      <path
        d="M5 3h4v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"
        fill="currentColor"
        stroke="none"
        className={
          open
            ? "opacity-100 transition-opacity duration-200 motion-reduce:transition-none"
            : "opacity-0 transition-opacity duration-200 motion-reduce:transition-none"
        }
      />
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M9 3v18" />
    </svg>
  );
}

export default function TitleBar({
  showWorkspaceControls = true,
  layoutMode = "single",
  onChangeLayoutMode,
  sidebarOpen = false,
  onToggleSidebar,
  onOpenCommandPalette,
  availableUpdate = null,
  isInstallingUpdate = false,
  updateProgress = null,
  onInstallUpdate,
  canInstallPwa = false,
  onInstallPwa,
}: TitleBarProps) {
  const isTauri = isTauriEnv();
  const paletteShortcut = formatShortcut("K");
  const [isMaximizeHovered, setIsMaximizeHovered] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const register = async () => {
      try {
        const uEnter = await listen("tauri-snap://snap/mouseenter", () => {
          if (!disposed) setIsMaximizeHovered(true);
        });
        const uLeave = await listen("tauri-snap://snap/mouseleave", () => {
          if (!disposed) setIsMaximizeHovered(false);
        });
        if (disposed) {
          uEnter();
          uLeave();
        } else {
          unlisteners.push(uEnter, uLeave);
        }
      } catch {
        // ignore in non-Tauri / test environments
      }
    };
    void register();
    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [isTauri]);

  const runWindowAction = (action: "minimize" | "maximize" | "close") => {
    try {
      const win = getCurrentWindow();
      if (action === "minimize") {
        void win.minimize();
      } else if (action === "maximize") {
        void win.toggleMaximize();
      } else {
        void win.close();
      }
    } catch {
      // ignore in non-Tauri / test environments
    }
  };

  return (
    <div
      data-tauri-drag-region="deep"
      className="sticky top-0 z-30 h-11 md:h-10 px-2 border-b border-border bg-card/95 backdrop-blur-sm flex items-center justify-between gap-2 md:gap-3 shrink-0 select-none"
    >
      <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
        {showWorkspaceControls && onToggleSidebar && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle sidebar"
            aria-pressed={sidebarOpen}
            title={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            onClick={onToggleSidebar}
            className="h-9 w-9 md:h-7 md:w-7 text-muted-foreground hover:text-foreground"
          >
            <SidebarToggleIcon open={sidebarOpen} />
          </Button>
        )}
        <div className="flex items-center px-1" title="Helix">
          <img
            src="/icon-192.png"
            alt="Helix"
            draggable={false}
            className="h-5 w-5 object-contain"
          />
        </div>
      </div>

      <div className="flex-1 self-stretch flex items-center justify-center min-w-0">
        {showWorkspaceControls && onOpenCommandPalette && (
          <button
            type="button"
            aria-label="Command palette"
            title={`Search projects, chats, or commands (${paletteShortcut})`}
            onClick={onOpenCommandPalette}
            className="w-full max-w-md h-9 md:h-7 px-2.5 md:px-3 rounded-md border border-border/80 bg-muted/50 hover:bg-muted text-xs text-muted-foreground hover:text-foreground flex items-center justify-between gap-2 transition-colors min-w-0"
          >
            <span className="flex items-center gap-2 min-w-0 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate sm:hidden">Search…</span>
              <span className="truncate hidden sm:inline">
                Search projects, chats, or commands…
              </span>
            </span>
            <kbd className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded border border-border bg-background/70 text-muted-foreground shrink-0">
              {paletteShortcut}
            </kbd>
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {!isTauri && canInstallPwa && onInstallPwa && (
          <button
            type="button"
            aria-label="Install Helix app"
            title="Install Helix as an app"
            onClick={onInstallPwa}
            className="h-9 md:h-7 px-2.5 rounded-md border border-border/80 bg-muted/40 hover:bg-accent text-muted-foreground hover:text-foreground text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>Install</span>
          </button>
        )}
        {availableUpdate && onInstallUpdate && (
          <button
            type="button"
            aria-label={`Install update v${availableUpdate.version}`}
            title={`Helix v${availableUpdate.version} is available — click to install and restart`}
            disabled={isInstallingUpdate}
            onClick={onInstallUpdate}
            className="h-7 px-2.5 rounded-md border border-primary/40 bg-primary/15 hover:bg-primary/25 text-primary text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {!isInstallingUpdate && (
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse shrink-0" />
            )}
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isInstallingUpdate
                ? updateProgress != null
                  ? `Updating… ${updateProgress}%`
                  : "Updating…"
                : `Update v${availableUpdate.version}`}
            </span>
          </button>
        )}
        {showWorkspaceControls && onChangeLayoutMode && (
          <div className="hidden md:flex items-center gap-0.5">
            <Button
              variant={layoutMode === "single" ? "secondary" : "ghost"}
              size="xs"
              aria-label="Single view"
              title="Single view"
              onClick={() => onChangeLayoutMode("single")}
              className="h-7 w-7 p-0"
            >
              <Square className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={layoutMode === "split" ? "secondary" : "ghost"}
              size="xs"
              aria-label="Split view"
              title="Split view (2 tiles)"
              onClick={() => onChangeLayoutMode("split")}
              className="h-7 w-7 p-0"
            >
              <Columns2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant={layoutMode === "grid" ? "secondary" : "ghost"}
              size="xs"
              aria-label="Grid view"
              title="Grid view (up to 4 tiles)"
              onClick={() => onChangeLayoutMode("grid")}
              className="h-7 w-7 p-0"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}

        {isTauri && (
          <div className="flex items-center gap-0.5 pl-1.5 ml-1 border-l border-border/70">
            <button
              type="button"
              aria-label="Minimize window"
              title="Minimize"
              onClick={() => runWindowAction("minimize")}
              className="h-7 w-8 inline-flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              id="titlebar-maximize-btn"
              type="button"
              aria-label="Maximize window"
              title="Maximize / Restore"
              onClick={() => runWindowAction("maximize")}
              className={`h-7 w-8 inline-flex items-center justify-center rounded transition-colors cursor-pointer ${
                isMaximizeHovered
                  ? "bg-accent text-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Close window"
              title="Close"
              onClick={() => runWindowAction("close")}
              className="h-7 w-8 inline-flex items-center justify-center rounded hover:bg-destructive hover:text-destructive-foreground text-muted-foreground transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
