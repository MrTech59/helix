import { useSyncExternalStore } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Loader2,
  X,
} from "lucide-react";
import { openFileInDefaultApp, openFileLink } from "../api";
import { cn } from "../lib/utils";
import {
  dismissFileDownload,
  getFileDownloadsSnapshot,
  subscribeFileDownloads,
} from "../utils/fileDownloads";

function formatDownloadBytes(bytes?: number): string {
  if (bytes === undefined || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FileDownloadsTray() {
  const downloads = useSyncExternalStore(
    subscribeFileDownloads,
    getFileDownloadsSnapshot,
    getFileDownloadsSnapshot,
  );

  if (downloads.length === 0) return null;

  return (
    <div
      role="status"
      aria-label="File downloads"
      className="fixed bottom-4 right-4 z-50 w-80 space-y-2"
    >
      {downloads.map((item) => (
        <div
          key={item.id}
          className="rounded-xl border border-border bg-card/95 backdrop-blur-sm text-card-foreground shadow-2xl p-3 text-xs space-y-2"
        >
          <div className="flex items-start gap-2.5">
            {item.status === "downloading" ? (
              <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0 mt-0.5" />
            ) : item.status === "completed" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-medium truncate text-foreground">
                {item.fileName}
              </div>
              <div className="text-[11px] text-muted-foreground truncate">
                {item.status === "downloading"
                  ? `Downloading… ${item.progress}%`
                  : item.status === "completed"
                    ? item.savedPath
                      ? `Saved to Downloads${item.sizeBytes !== undefined ? ` · ${formatDownloadBytes(item.sizeBytes)}` : ""}`
                      : `Downloaded${item.sizeBytes !== undefined ? ` · ${formatDownloadBytes(item.sizeBytes)}` : ""}`
                    : item.error || "Download failed"}
              </div>
            </div>
            <button
              type="button"
              aria-label="Dismiss download"
              onClick={() => dismissFileDownload(item.id)}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={item.progress}
              className={cn(
                "h-full transition-all duration-150",
                item.status === "error"
                  ? "bg-destructive"
                  : item.status === "completed"
                    ? "bg-emerald-500"
                    : "bg-primary",
              )}
              style={{ width: `${item.progress}%` }}
            />
          </div>

          {item.status === "completed" && item.savedPath && (
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  if (item.savedPath) {
                    void openFileInDefaultApp(item.savedPath).catch(() => {});
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-background hover:bg-accent text-foreground text-[11px] font-medium transition-colors"
              >
                <ExternalLink className="h-3 w-3" />
                <span>Open file</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (item.savedPath) {
                    void openFileLink(item.savedPath).catch(() => {});
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border bg-background hover:bg-accent text-foreground text-[11px] font-medium transition-colors"
              >
                <FolderOpen className="h-3 w-3 text-amber-400" />
                <span>Show in folder</span>
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
