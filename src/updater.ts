import pkg from "../package.json";
import { applyServerUpdate, checkServerUpdate } from "./api";
import {
  backendListen,
  getActiveRemoteBackend,
  isLocalBackend,
  isTauriEnv,
  isValidServerUrl,
} from "./backend";

export const FALLBACK_APP_VERSION = pkg.version;

export function canCheckForUpdates(): boolean {
  return isTauriEnv() || getActiveRemoteBackend() !== null;
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriEnv()) {
    return FALLBACK_APP_VERSION;
  }

  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return FALLBACK_APP_VERSION;
  }
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes?: string | null;
  date?: string | null;
  target?: "desktop" | "server";
  install: (onProgress?: (percent: number | null) => void) => Promise<void>;
}

async function waitForServerRestart(
  baseUrl: string,
  expectedVersion: string,
  timeoutMs = 45_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  // Give the server a moment to begin shutting down before polling
  await new Promise((r) => setTimeout(r, 1500));
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${baseUrl}/api/health`, { cache: "no-store" });
      if (resp.ok) {
        const data = (await resp.json()) as { version?: string };
        if (!expectedVersion || data.version === expectedVersion) {
          return;
        }
      }
    } catch {
      // Server is restarting; keep polling
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function checkForAppUpdate(): Promise<UpdateInfo | null> {
  // 1. Desktop app connected to local backend -> Tauri updater
  if (isLocalBackend()) {
    const [{ check }, { relaunch }] = await Promise.all([
      import("@tauri-apps/plugin-updater"),
      import("@tauri-apps/plugin-process"),
    ]);

    const update = await check();
    if (!update) {
      return null;
    }

    return {
      version: update.version,
      currentVersion: update.currentVersion,
      notes: update.body,
      date: update.date,
      target: "desktop",
      install: async (onProgress) => {
        let totalBytes = 0;
        let downloadedBytes = 0;

        await update.downloadAndInstall((event) => {
          if (event.event === "Started") {
            totalBytes = event.data.contentLength ?? 0;
            downloadedBytes = 0;
            onProgress?.(totalBytes > 0 ? 0 : null);
          } else if (event.event === "Progress") {
            downloadedBytes += event.data.chunkLength;
            if (totalBytes > 0) {
              onProgress?.(
                Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)),
              );
            } else {
              onProgress?.(null);
            }
          } else if (event.event === "Finished") {
            onProgress?.(100);
          }
        });

        await relaunch();
      },
    };
  }

  // 2. Web / PWA or Desktop connected to a remote headless helix-server
  const remote = getActiveRemoteBackend();
  if (!remote || !isValidServerUrl(remote.url)) {
    return null;
  }

  const info = await checkServerUpdate();
  if (!info.updateAvailable || !info.selfUpdateSupported) {
    return null;
  }

  return {
    version: info.latestVersion,
    currentVersion: info.currentVersion,
    notes: info.notes,
    date: info.pubDate,
    target: "server",
    install: async (onProgress) => {
      onProgress?.(0);
      let unlisten: (() => void) | null = null;
      try {
        unlisten = await backendListen<{
          stage?: string;
          percent?: number | null;
        }>("server:update-progress", (event) => {
          const pct = event.payload?.percent;
          if (typeof pct === "number") {
            onProgress?.(pct);
          }
        });
      } catch {
        // Progress streaming is optional
      }

      try {
        await applyServerUpdate();
        onProgress?.(100);
        await waitForServerRestart(remote.url, info.latestVersion);
        if (typeof window !== "undefined" && !isTauriEnv()) {
          window.location.reload();
        }
      } finally {
        unlisten?.();
      }
    },
  };
}
