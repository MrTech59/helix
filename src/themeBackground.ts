import { fetchRemoteAttachmentBlob, getAttachmentData } from "./api";
import { getActiveBackendId, isLocalBackend } from "./backend";
import {
  setDocumentBackgroundImageUrl,
  type ThemeBackgroundImage,
} from "./themes";

interface CachedBackgroundEntry {
  url: string;
  isObjectUrl: boolean;
}

const resolvedUrlCache = new Map<string, CachedBackgroundEntry>();
const pendingLoads = new Map<string, Promise<string | null>>();
let activeSyncSeq = 0;

function cacheKeyFor(assetId: string, backendKey?: string): string {
  const key = backendKey ?? getActiveBackendId();
  return `${key}:${assetId}`;
}

/**
 * Resolve a backend attachment asset ID into a displayable `blob:` or `data:image/` URL.
 * Uses authenticated HTTP blob fetch for remote web/mobile backends and Tauri IPC for local desktop.
 */
export async function resolveThemeBackgroundAssetUrl(
  assetId: string,
  backendKey?: string,
): Promise<string | null> {
  const key = cacheKeyFor(assetId, backendKey);
  const cached = resolvedUrlCache.get(key);
  if (cached) return cached.url;

  const inflight = pendingLoads.get(key);
  if (inflight) return inflight;

  const promise = (async (): Promise<string | null> => {
    try {
      if (!isLocalBackend()) {
        const blob = await fetchRemoteAttachmentBlob(assetId, "full");
        if (!blob) return null;
        const objectUrl = URL.createObjectURL(blob);
        resolvedUrlCache.set(key, { url: objectUrl, isObjectUrl: true });
        return objectUrl;
      }

      const data = await getAttachmentData(assetId, "full");
      if (!data?.dataUrl || !data.dataUrl.startsWith("data:image/")) {
        return null;
      }
      resolvedUrlCache.set(key, { url: data.dataUrl, isObjectUrl: false });
      return data.dataUrl;
    } catch {
      return null;
    } finally {
      pendingLoads.delete(key);
    }
  })();

  pendingLoads.set(key, promise);
  return promise;
}

/**
 * Synchronize the document's CSS `--bg-image-url` custom property with the active
 * (or live-previewed) theme's `backgroundImage` settings.
 */
export function syncDocumentBackgroundImage(
  bgImage: ThemeBackgroundImage | undefined,
  backendKey?: string,
): void {
  const seq = ++activeSyncSeq;

  if (!bgImage?.enabled || !bgImage.assetId) {
    setDocumentBackgroundImageUrl(null);
    return;
  }

  const assetId = bgImage.assetId;
  const cached = resolvedUrlCache.get(cacheKeyFor(assetId, backendKey));
  if (cached) {
    setDocumentBackgroundImageUrl(cached.url);
    return;
  }

  void resolveThemeBackgroundAssetUrl(assetId, backendKey).then((url) => {
    if (seq !== activeSyncSeq) return;
    setDocumentBackgroundImageUrl(url);
  });
}

/**
 * Pre-populate the cache (e.g. immediately after uploading a new background image)
 * so live preview renders without a round-trip flash.
 */
export function primeThemeBackgroundCache(
  assetId: string,
  url: string,
  isObjectUrl: boolean,
  backendKey?: string,
): void {
  const key = cacheKeyFor(assetId, backendKey);
  const existing = resolvedUrlCache.get(key);
  if (existing && existing.isObjectUrl && existing.url !== url) {
    try {
      URL.revokeObjectURL(existing.url);
    } catch {
      // ignore revoke failures in non-browser environments
    }
  }
  resolvedUrlCache.set(key, { url, isObjectUrl });
}

/** Clear cached background URLs (primarily for tests or backend resets). */
export function clearThemeBackgroundCache(): void {
  for (const entry of resolvedUrlCache.values()) {
    if (entry.isObjectUrl) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
  }
  resolvedUrlCache.clear();
  pendingLoads.clear();
  activeSyncSeq += 1;
}
