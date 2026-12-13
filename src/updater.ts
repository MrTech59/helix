import pkg from "../package.json";
import { isTauriEnv } from "./backend";

export const FALLBACK_APP_VERSION = pkg.version;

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
  install: (onProgress?: (percent: number | null) => void) => Promise<void>;
}

export async function checkForAppUpdate(): Promise<UpdateInfo | null> {
  if (!isTauriEnv()) {
    return null;
  }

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
