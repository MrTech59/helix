import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  FolderOpen,
  Music,
  RotateCcw,
} from "lucide-react";
import type { WorkspaceFileContent } from "../types";
import { cn } from "../lib/utils";

const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2] as const;

export function formatMediaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0
    ? `${pad(hours)}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  if (idx < 0 || idx === name.length - 1) return "";
  return name.slice(idx).toLowerCase();
}

export interface WorkspaceMediaPlayerProps {
  file: WorkspaceFileContent;
  label: string;
  streamUrl: string | null;
  isLocal: boolean;
  onDownload: () => void;
  onRevealInExplorer: () => void;
  onOpenExternally: (filePath: string) => void;
}

export default function WorkspaceMediaPlayer({
  file,
  label,
  streamUrl,
  isLocal,
  onDownload,
  onRevealInExplorer,
  onOpenExternally,
}: WorkspaceMediaPlayerProps) {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [duration, setDuration] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    setMediaError(null);
    setDuration(null);
    setDimensions(null);
    setRetryNonce(0);
  }, [streamUrl, file.path]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, streamUrl, retryNonce]);

  const handleLoadedMetadata = () => {
    const el = mediaRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration);
    }
    if (el instanceof HTMLVideoElement) {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setDimensions({ width: el.videoWidth, height: el.videoHeight });
      }
    }
  };

  const handleMediaError = () => {
    const ext = getFileExtension(label || file.relativePath);
    const formatLabel = [ext, file.mimeType].filter(Boolean).join(" / ");
    setMediaError(
      formatLabel
        ? `This media format or codec (${formatLabel}) could not be played natively in the embedded player.`
        : "This media file could not be played natively in the embedded player.",
    );
  };

  const handleRetry = () => {
    setMediaError(null);
    setDuration(null);
    setDimensions(null);
    setRetryNonce((n) => n + 1);
  };

  const isVideo = file.mediaKind === "video";
  const showFallback = !streamUrl || Boolean(mediaError);

  return (
    <div
      className="flex flex-col items-center gap-3 p-4 rounded-xl border border-border/70 bg-card/40 max-w-5xl mx-auto"
      data-testid="workspace-media-player"
    >
      {showFallback ? (
        <div
          role="alert"
          className="w-full max-w-xl flex flex-col items-center text-center gap-3 p-6 rounded-lg border border-amber-500/30 bg-amber-500/10"
        >
          <AlertCircle className="h-7 w-7 text-amber-400 shrink-0" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              Unable to play media inline
            </p>
            <p className="text-xs text-muted-foreground">
              {mediaError ??
                "Streaming URL is unavailable for the current backend connection."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {isLocal && file.path && (
              <button
                type="button"
                onClick={() => onOpenExternally(file.path)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background text-foreground hover:bg-accent transition-colors text-xs font-medium"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Externally
              </button>
            )}
            {isLocal && (
              <button
                type="button"
                onClick={onRevealInExplorer}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background text-foreground hover:bg-accent transition-colors text-xs font-medium"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                Show in Explorer
              </button>
            )}
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background text-foreground hover:bg-accent transition-colors text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
            {streamUrl && (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors text-xs font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retry
              </button>
            )}
          </div>
        </div>
      ) : isVideo ? (
        <div className="w-full flex items-center justify-center rounded-lg bg-black/90 border border-border/60 overflow-hidden">
          <video
            key={`${streamUrl}-${retryNonce}`}
            ref={(el) => {
              mediaRef.current = el;
            }}
            controls
            playsInline
            preload="metadata"
            src={streamUrl}
            aria-label={label}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleMediaError}
            className="max-w-full max-h-[70vh] w-auto h-auto outline-none"
          />
        </div>
      ) : (
        <div className="w-full max-w-xl flex flex-col items-center gap-3 p-5 rounded-lg border border-border/60 bg-muted/30">
          <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <span className="h-8 w-8 rounded-full bg-teal-500/15 border border-teal-500/30 text-teal-400 inline-flex items-center justify-center">
              <Music className="h-4 w-4" />
            </span>
            <span className="font-medium text-foreground truncate max-w-[360px]">
              {label}
            </span>
          </div>
          <audio
            key={`${streamUrl}-${retryNonce}`}
            ref={(el) => {
              mediaRef.current = el;
            }}
            controls
            preload="metadata"
            src={streamUrl}
            aria-label={label}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleMediaError}
            className="w-full"
          />
        </div>
      )}

      {/* Metadata & Controls Bar */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-border/50 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0 font-mono">
          <span className="truncate max-w-[260px]" title={file.relativePath}>
            {file.relativePath}
          </span>
          <span aria-hidden="true">·</span>
          <span>{formatMediaFileSize(file.sizeBytes)}</span>
          {file.mimeType && (
            <>
              <span aria-hidden="true">·</span>
              <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                {file.mimeType}
              </span>
            </>
          )}
          {dimensions && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="media-dimensions">
                {dimensions.width}×{dimensions.height}
              </span>
            </>
          )}
          {duration !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span data-testid="media-duration">
                {formatMediaDuration(duration)}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!showFallback && (
            <div
              role="group"
              aria-label="Playback speed"
              className="inline-flex rounded-md border border-border/80 overflow-hidden bg-background/60"
            >
              {PLAYBACK_RATES.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  aria-pressed={playbackRate === rate}
                  onClick={() => setPlaybackRate(rate)}
                  className={cn(
                    "px-2 py-1 text-[10px] font-medium transition-colors border-r border-border/60 last:border-r-0",
                    playbackRate === rate
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                  )}
                >
                  {rate}x
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border/80 bg-background/80 text-foreground hover:bg-accent transition-colors text-[11px] font-medium"
          >
            <Download className="h-3 w-3" />
            Download
          </button>

          {isLocal && file.path && (
            <button
              type="button"
              onClick={() => onOpenExternally(file.path)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border/80 bg-background/80 text-foreground hover:bg-accent transition-colors text-[11px] font-medium"
            >
              <ExternalLink className="h-3 w-3" />
              Open Externally
            </button>
          )}

          {isLocal && (
            <button
              type="button"
              onClick={onRevealInExplorer}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-border/80 bg-background/80 text-foreground hover:bg-accent transition-colors text-[11px] font-medium"
            >
              <FolderOpen className="h-3 w-3 text-amber-400" />
              Show in Explorer
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
