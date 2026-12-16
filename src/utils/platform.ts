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

export type DesktopOs = "windows" | "macos" | "linux";

export function detectDesktopOs(nav?: NavigatorLike): DesktopOs {
  if (isMacOs(nav)) return "macos";
  const source =
    nav ?? (typeof navigator !== "undefined" ? navigator : undefined);
  if (!source) return "linux";
  const platform = (source.platform ?? "").toLowerCase();
  const ua = (source.userAgent ?? "").toLowerCase();
  if (platform.includes("win") || ua.includes("windows")) {
    return "windows";
  }
  return "linux";
}

export function getAutostartLabel(nav?: NavigatorLike): string {
  switch (detectDesktopOs(nav)) {
    case "windows":
      return "Start with Windows";
    case "macos":
      return "Start with macOS";
    case "linux":
      return "Start on login";
  }
}
