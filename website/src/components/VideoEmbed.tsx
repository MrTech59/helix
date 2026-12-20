import { Film } from 'lucide-react';
import { getCaptionVttPath, getMediaAsset, withBase } from '../lib/media';

interface VideoEmbedProps {
  videoFilename: string;
  posterFilename: string;
  caption?: string;
  title?: string;
  className?: string;
  muted?: boolean;
}

export function VideoEmbed({
  videoFilename,
  posterFilename,
  caption,
  title,
  className = '',
  muted = true,
}: VideoEmbedProps) {
  const asset = getMediaAsset(videoFilename);
  const resolvedTitle = title || asset?.alt || 'Helix Feature Demo';
  const resolvedCaption = caption || asset?.caption || title || 'Helix feature demonstration';
  const resolutionLabel = asset?.height && asset.height >= 1080 ? '1080p MP4' : '720p MP4';
  const durationLabel = asset?.durationSec
    ? `${Math.round(asset.durationSec)}s · ${resolutionLabel}`
    : resolutionLabel;

  return (
    <figure
      className={`overflow-hidden rounded-2xl border border-white/[0.1] bg-surface-900 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.75)] ring-1 ring-inset ring-white/[0.05] ${className}`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-surface-925 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
          </div>
          <span className="truncate font-mono text-[11px] text-zinc-400">{resolvedTitle}</span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
          <Film className="h-3 w-3 text-brand-400" aria-hidden="true" />
          {durationLabel}
        </span>
      </div>

      <div className="relative aspect-video w-full bg-surface-950">
        <video
          className="block h-full w-full object-contain"
          controls
          playsInline
          muted={muted}
          preload="metadata"
          poster={withBase(`media/${posterFilename}`)}
          aria-label={asset?.alt || resolvedCaption}
          onLoadedMetadata={(event) => {
            for (const track of Array.from(event.currentTarget.textTracks)) {
              track.mode = 'disabled';
            }
          }}
        >
          <source src={withBase(`media/${videoFilename}`)} type="video/mp4" />
          <track
            kind="captions"
            src={getCaptionVttPath(videoFilename)}
            srcLang="en"
            label="English captions"
          />
          Your browser does not support HTML5 video playback.
        </video>
      </div>

      <figcaption className="border-t border-white/[0.07] bg-surface-925/80 px-4 py-3 text-xs leading-relaxed text-zinc-400">
        {resolvedCaption}
      </figcaption>
    </figure>
  );
}
