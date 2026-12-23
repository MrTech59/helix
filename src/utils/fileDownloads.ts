import {
  downloadSessionWorkspaceFile,
  readSessionWorkspaceFileForDownload,
} from "../api";
import { isLocalBackend } from "../backend";

export interface DownloadToastItem {
  id: string;
  fileName: string;
  status: "downloading" | "completed" | "error";
  progress: number;
  sizeBytes?: number;
  savedPath?: string;
  error?: string;
}

type Listener = () => void;

let items: DownloadToastItem[] = [];
const listeners = new Set<Listener>();
const dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setItems(updater: (prev: DownloadToastItem[]) => DownloadToastItem[]) {
  items = updater(items);
  emit();
}

function fileBasename(p: string): string {
  const norm = p.replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export function subscribeFileDownloads(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFileDownloadsSnapshot(): DownloadToastItem[] {
  return items;
}

export function dismissFileDownload(id: string): void {
  const timer = dismissTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    dismissTimers.delete(id);
  }
  setItems((prev) => prev.filter((d) => d.id !== id));
}

export function clearFileDownloadsForTest(): void {
  for (const timer of dismissTimers.values()) {
    clearTimeout(timer);
  }
  dismissTimers.clear();
  items = [];
  emit();
}

export async function startWorkspaceFileDownload(
  sessionId: string,
  path: string,
): Promise<void> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const initialName = fileBasename(path) || "download";
  setItems((prev) => [
    ...prev.slice(-2),
    {
      id,
      fileName: initialName,
      status: "downloading",
      progress: 20,
    },
  ]);

  const progressTimer = setInterval(() => {
    setItems((prev) =>
      prev.map((d) =>
        d.id === id && d.status === "downloading"
          ? { ...d, progress: Math.min(90, d.progress + 15) }
          : d,
      ),
    );
  }, 140);

  try {
    if (isLocalBackend()) {
      const saved = await downloadSessionWorkspaceFile(sessionId, path);
      setItems((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                fileName: saved.fileName || initialName,
                status: "completed",
                progress: 100,
                sizeBytes: saved.sizeBytes,
                savedPath: saved.savedPath,
              }
            : d,
        ),
      );
    } else {
      const res = await readSessionWorkspaceFileForDownload(sessionId, path);
      const link = document.createElement("a");
      // Use a Blob URL instead of a `data:` URL so large downloads are not
      // limited by browser `data:` URL length restrictions. Fall back to a
      // data: URL for environments (e.g. jsdom) that don't support
      // URL.createObjectURL.
      const bytes = Uint8Array.from(atob(res.base64Data), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], {
        type: res.mimeType || "application/octet-stream",
      });
      let url: string;
      if (typeof URL.createObjectURL === "function") {
        url = URL.createObjectURL(blob);
        // Defer revocation so the browser has time to pick up the Blob URL
        // before it is released (especially important for Safari/Firefox and
        // large Blobs).
        setTimeout(() => {
          URL.revokeObjectURL(url);
        }, 60_000);
      } else {
        url = `data:${res.mimeType || "application/octet-stream"};base64,${res.base64Data}`;
      }
      link.href = url;
      link.download = res.name || initialName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setItems((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                fileName: res.name || initialName,
                status: "completed",
                progress: 100,
                sizeBytes: res.sizeBytes,
              }
            : d,
        ),
      );
    }

    const timer = setTimeout(() => {
      dismissTimers.delete(id);
      setItems((prev) => prev.filter((d) => d.id !== id));
    }, 12000);
    dismissTimers.set(id, timer);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : String(err || "Download failed");
    setItems((prev) =>
      prev.map((d) =>
        d.id === id
          ? { ...d, status: "error", progress: 100, error: msg }
          : d,
      ),
    );
  } finally {
    clearInterval(progressTimer);
  }
}
