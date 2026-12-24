export const GITHUB_REPO = 'toolsmith-dev/helix';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

export type DownloadPlatformId =
  | 'windows'
  | 'macos-arm64'
  | 'macos-x64'
  | 'linux-appimage'
  | 'linux-deb'
  | 'linux-rpm';

export type OsFamily = 'windows' | 'macos' | 'linux';

export interface DownloadOption {
  id: DownloadPlatformId;
  osFamily: OsFamily;
  primaryLabel: string;
  alsoForLabel: string;
  menuTitle: string;
  menuSubtitle: string;
  formatBadge: string;
}

export const DOWNLOAD_OPTIONS: DownloadOption[] = [
  {
    id: 'windows',
    osFamily: 'windows',
    primaryLabel: 'Download for Windows',
    alsoForLabel: 'Windows',
    menuTitle: 'Windows',
    menuSubtitle: 'Windows 10/11 (.exe)',
    formatBadge: '.exe',
  },
  {
    id: 'macos-arm64',
    osFamily: 'macos',
    primaryLabel: 'Download for macOS',
    alsoForLabel: 'Apple Silicon',
    menuTitle: 'macOS Apple Silicon',
    menuSubtitle: 'M-series Macs (.dmg)',
    formatBadge: '.dmg',
  },
  {
    id: 'macos-x64',
    osFamily: 'macos',
    primaryLabel: 'Download for macOS (Intel)',
    alsoForLabel: 'Intel',
    menuTitle: 'macOS Intel',
    menuSubtitle: 'Intel Macs (.dmg)',
    formatBadge: '.dmg',
  },
  {
    id: 'linux-appimage',
    osFamily: 'linux',
    primaryLabel: 'Download for Linux',
    alsoForLabel: 'Linux',
    menuTitle: 'Linux (AppImage)',
    menuSubtitle: 'Universal Linux (.AppImage)',
    formatBadge: '.AppImage',
  },
  {
    id: 'linux-deb',
    osFamily: 'linux',
    primaryLabel: 'Download for Linux (.deb)',
    alsoForLabel: 'Linux',
    menuTitle: 'Linux (.deb)',
    menuSubtitle: 'Debian / Ubuntu (.deb)',
    formatBadge: '.deb',
  },
  {
    id: 'linux-rpm',
    osFamily: 'linux',
    primaryLabel: 'Download for Linux (.rpm)',
    alsoForLabel: 'Linux',
    menuTitle: 'Linux (.rpm)',
    menuSubtitle: 'Fedora / RHEL (.rpm)',
    formatBadge: '.rpm',
  },
];

export interface NavigatorSignals {
  userAgent?: string;
  platform?: string;
  uaDataPlatform?: string;
  uaDataArchitecture?: string;
  maxTouchPoints?: number;
}

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export interface ResolvedReleaseDownloads {
  version: string | null;
  releaseUrl: string;
  urls: Record<DownloadPlatformId, string>;
  directFlags: Record<DownloadPlatformId, boolean>;
}

export function getDownloadOption(id: DownloadPlatformId): DownloadOption {
  const found = DOWNLOAD_OPTIONS.find((opt) => opt.id === id);
  return found ?? DOWNLOAD_OPTIONS[0];
}

export function getOptionsForOsFamily(osFamily: OsFamily): DownloadOption[] {
  return DOWNLOAD_OPTIONS.filter((opt) => opt.osFamily === osFamily);
}

export function detectPlatformFromSignals(signals: NavigatorSignals): DownloadPlatformId | null {
  const ua = (signals.userAgent ?? '').toLowerCase();
  const plat = (signals.platform ?? '').toLowerCase();
  const uaPlat = (signals.uaDataPlatform ?? '').toLowerCase();
  const arch = (signals.uaDataArchitecture ?? '').toLowerCase();
  const touchPoints = signals.maxTouchPoints ?? 0;

  // Mobile and tablet devices get a neutral download button with all desktop options listed.
  if (
    ua.includes('android') ||
    ua.includes('iphone') ||
    ua.includes('ipad') ||
    ua.includes('ipod') ||
    (plat === 'macintel' && touchPoints > 1)
  ) {
    return null;
  }

  if (uaPlat.includes('win') || plat.includes('win') || ua.includes('windows')) {
    return 'windows';
  }

  if (
    uaPlat.includes('mac') ||
    plat.includes('mac') ||
    ua.includes('mac os x') ||
    ua.includes('macintosh')
  ) {
    if (arch === 'x86' || arch === 'x86_64' || arch === 'amd64') {
      return 'macos-x64';
    }
    if (arch === 'arm' || arch === 'arm64' || arch === 'aarch64') {
      return 'macos-arm64';
    }
    // Modern Macs default to Apple Silicon; Intel is shown first in the dropdown.
    return 'macos-arm64';
  }

  if (
    uaPlat.includes('linux') ||
    plat.includes('linux') ||
    ua.includes('linux') ||
    ua.includes('x11')
  ) {
    return 'linux-appimage';
  }

  return null;
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
    getHighEntropyValues?: (hints: string[]) => Promise<{
      platform?: string;
      architecture?: string;
    }>;
  };
}

export function detectBrowserPlatformSync(): DownloadPlatformId | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithUAData;
  return detectPlatformFromSignals({
    userAgent: nav.userAgent,
    platform: nav.platform,
    uaDataPlatform: nav.userAgentData?.platform,
    maxTouchPoints: nav.maxTouchPoints,
  });
}

export async function detectBrowserPlatform(): Promise<DownloadPlatformId | null> {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as NavigatorWithUAData;
  let uaDataPlatform = nav.userAgentData?.platform;
  let uaDataArchitecture: string | undefined;

  if (nav.userAgentData?.getHighEntropyValues) {
    try {
      const entropy = await nav.userAgentData.getHighEntropyValues(['platform', 'architecture']);
      if (entropy.platform) uaDataPlatform = entropy.platform;
      if (entropy.architecture) uaDataArchitecture = entropy.architecture;
    } catch {
      // Ignore permission or unsupported errors and rely on standard navigator fields.
    }
  }

  return detectPlatformFromSignals({
    userAgent: nav.userAgent,
    platform: nav.platform,
    uaDataPlatform,
    uaDataArchitecture,
    maxTouchPoints: nav.maxTouchPoints,
  });
}

export function getAlsoForSummary(primaryId: DownloadPlatformId | null): string {
  if (primaryId === 'windows') {
    return 'Also for Apple Silicon · Intel · Linux';
  }
  if (primaryId === 'macos-arm64') {
    return 'Also for Intel · Windows · Linux';
  }
  if (primaryId === 'macos-x64') {
    return 'Also for Apple Silicon · Windows · Linux';
  }
  if (
    primaryId === 'linux-appimage' ||
    primaryId === 'linux-deb' ||
    primaryId === 'linux-rpm'
  ) {
    return 'Also for .deb · .rpm · Windows · macOS';
  }
  return 'Windows · Apple Silicon · Intel · Linux';
}

export function getDropdownOptions(primaryId: DownloadPlatformId | null): DownloadOption[] {
  if (!primaryId) {
    return DOWNLOAD_OPTIONS;
  }

  const remaining = DOWNLOAD_OPTIONS.filter((opt) => opt.id !== primaryId);

  // When on macOS, put the alternate macOS architecture first, then Windows, then Linux.
  if (primaryId === 'macos-arm64' || primaryId === 'macos-x64') {
    return [
      ...remaining.filter((opt) => opt.osFamily === 'macos'),
      ...remaining.filter((opt) => opt.osFamily === 'windows'),
      ...remaining.filter((opt) => opt.osFamily === 'linux'),
    ];
  }

  // When on Linux, put the other Linux package formats first so .deb/.rpm are one click away.
  if (primaryId.startsWith('linux-')) {
    return [
      ...remaining.filter((opt) => opt.osFamily === 'linux'),
      ...remaining.filter((opt) => opt.osFamily === 'windows'),
      ...remaining.filter((opt) => opt.osFamily === 'macos'),
    ];
  }

  return remaining;
}

const ASSET_MATCHERS: Record<DownloadPlatformId, RegExp[]> = {
  windows: [/x64-setup\.exe$/i, /\.exe$/i, /\.msi$/i],
  'macos-arm64': [/aarch64\.dmg$/i, /arm64\.dmg$/i],
  'macos-x64': [/x64\.dmg$/i, /x86_64\.dmg$/i],
  'linux-appimage': [/amd64\.AppImage$/i, /\.AppImage$/i],
  'linux-deb': [/amd64\.deb$/i, /\.deb$/i],
  'linux-rpm': [/\.x86_64\.rpm$/i, /\.rpm$/i],
};

function findMatchingAssetUrl(
  assets: GitHubReleaseAsset[],
  patterns: RegExp[]
): string | null {
  for (const pattern of patterns) {
    const match = assets.find((asset) => pattern.test(asset.name) && Boolean(asset.browser_download_url));
    if (match) {
      return match.browser_download_url;
    }
  }
  return null;
}

export function createFallbackReleaseDownloads(): ResolvedReleaseDownloads {
  return {
    version: null,
    releaseUrl: GITHUB_RELEASES_URL,
    urls: {
      windows: GITHUB_RELEASES_URL,
      'macos-arm64': GITHUB_RELEASES_URL,
      'macos-x64': GITHUB_RELEASES_URL,
      'linux-appimage': GITHUB_RELEASES_URL,
      'linux-deb': GITHUB_RELEASES_URL,
      'linux-rpm': GITHUB_RELEASES_URL,
    },
    directFlags: {
      windows: false,
      'macos-arm64': false,
      'macos-x64': false,
      'linux-appimage': false,
      'linux-deb': false,
      'linux-rpm': false,
    },
  };
}

export function resolveReleaseDownloads(
  payload: GitHubReleasePayload | null | undefined
): ResolvedReleaseDownloads {
  const fallback = createFallbackReleaseDownloads();
  if (!payload) return fallback;

  const releaseUrl = payload.html_url || GITHUB_RELEASES_URL;
  const assets = Array.isArray(payload.assets) ? payload.assets : [];

  const urls = { ...fallback.urls };
  const directFlags = { ...fallback.directFlags };

  for (const option of DOWNLOAD_OPTIONS) {
    const matchedUrl = findMatchingAssetUrl(assets, ASSET_MATCHERS[option.id]);
    if (matchedUrl) {
      urls[option.id] = matchedUrl;
      directFlags[option.id] = true;
    } else {
      urls[option.id] = releaseUrl;
      directFlags[option.id] = false;
    }
  }

  return {
    version: payload.tag_name ?? null,
    releaseUrl,
    urls,
    directFlags,
  };
}

let cachedReleasePromise: Promise<ResolvedReleaseDownloads> | null = null;

export function fetchLatestReleaseDownloads(): Promise<ResolvedReleaseDownloads> {
  if (typeof fetch === 'undefined') {
    return Promise.resolve(createFallbackReleaseDownloads());
  }

  if (!cachedReleasePromise) {
    cachedReleasePromise = fetch(GITHUB_LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`GitHub API responded with ${res.status}`);
        }
        return res.json() as Promise<GitHubReleasePayload>;
      })
      .then((payload) => resolveReleaseDownloads(payload))
      .catch(() => createFallbackReleaseDownloads());
  }

  return cachedReleasePromise;
}
