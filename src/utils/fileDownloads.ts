import {
  downloadSessionWorkspaceFile,
  readSessionWorkspaceFileForDownload,
} from "../api";
import { isLocalBackend } from "../backend";
import { getAndroidBridge, parseAndroidSaveResult } from "../androidBridge";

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
      const android = getAndroidBridge();
      if (android && typeof android.saveBase64File === "function") {
        const saved = parseAndroidSaveResult(
          android.saveBase64File(
            res.name || initialName,
            res.mimeType || "application/octet-stream",
            res.base64Data,
          ),
        );
        if (!saved.ok) {
          throw new Error(saved.error || "Download failed");
        }
        setItems((prev) =>
          prev.map((d) =>
            d.id === id
              ? {
                  ...d,
                  fileName: saved.name || res.name || initialName,
                  status: "completed",
                  progress: 100,
                  sizeBytes: saved.size ?? res.sizeBytes,
                  savedPath: saved.uri,
                }
              : d,
          ),
        );
      } else {
        const link = document.createElement("a");
        link.href = `data:${res.mimeType || "application/octet-stream"};base64,${res.base64Data}`;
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
