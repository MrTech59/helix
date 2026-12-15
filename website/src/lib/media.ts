import mediaManifest from '../../content/media-manifest.json';

export interface MediaAsset {
  filename: string;
  path: string;
  type: 'video' | 'poster' | 'screenshot';
  poster?: string;
  width: number;
  height: number;
  durationSec?: number;
  codec?: string;
  sizeBytes: number;
  sizeKB: number;
  usedIn: string[];
  alt: string;
  caption: string;
}

export const MEDIA_ASSETS: MediaAsset[] = mediaManifest.assets as MediaAsset[];

export function getBaseUrl(): string {
  const base = import.meta.env.BASE_URL || '/helix-acp-harness/';
  return base.endsWith('/') ? base : `${base}/`;
}

export function withBase(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  return `${getBaseUrl()}${clean}`;
}

export function getMediaAsset(pathOrFilename: string): MediaAsset | undefined {
  const normalized = pathOrFilename.replace(/^media\//, '');
  return MEDIA_ASSETS.find(
    (a) => a.filename === normalized || a.path === pathOrFilename
  );
}

export function getCaptionVttPath(videoFilename: string): string {
  const baseName = videoFilename.replace(/\.mp4$/, '');
  return withBase(`media/${baseName}.vtt`);
}
