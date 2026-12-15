import { Film } from 'lucide-react';
import { getCaptionVttPath, getMediaAsset, withBase } from '../lib/media';

interface VideoEmbedProps {
  videoFilename: string;
  posterFilename: string;
  caption?: string;
  title?: string;
  className?: string;
}

export function VideoEmbed({
  videoFilename,
  posterFilename,
  caption,
  title,
  className = '',
}: VideoEmbedProps) {
  const asset = getMediaAsset(videoFilename);
  const resolvedCaption = caption || asset?.caption || title || 'Helix feature demonstration';
  const durationLabel = asset?.durationSec
    ? `${Math.round(asset.durationSec)}s · 720p MP4`
    : '720p MP4';

  return (
    <figure
      className={`overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/70 shadow-2xl shadow-black/50 ${className}`}
    >
      <div className="relative aspect-video w-full bg-surface-950">
        <video
          className="block h-full w-full object-contain"
          controls
          playsInline
          muted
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
      <figcaption className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-800/80 bg-slate-900/90 px-4 py-3 text-xs text-slate-300">
        <span className="leading-relaxed">{resolvedCaption}</span>
        <span className="inline-flex items-center gap-1.5 shrink-0 rounded-full border border-slate-700/80 bg-slate-800/80 px-2.5 py-0.5 text-[11px] font-mono text-slate-400">
          <Film className="h-3 w-3 text-brand-400" />
          {durationLabel}
        </span>
      </figcaption>
    </figure>
  );
}
