export interface NavigatorLike {
  platform?: string;
  userAgent?: string;
}

export function isMacOs(nav?: NavigatorLike): boolean {
  const source =
    nav ?? (typeof navigator !== "undefined" ? navigator : undefined);
  if (!source) return false;
  const platform = (source.platform ?? "").toLowerCase();
  if (platform.includes("mac")) return true;
  const ua = (source.userAgent ?? "").toLowerCase();
  return ua.includes("macintosh") || ua.includes("mac os x");
}

export function formatShortcut(key: string, nav?: NavigatorLike): string {
  return isMacOs(nav) ? `⌘${key}` : `Ctrl+${key}`;
}
