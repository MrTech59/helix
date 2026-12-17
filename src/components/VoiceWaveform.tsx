import { cn } from "../lib/utils";

export interface VoiceWaveformProps {
  /** Recent normalized amplitude levels in [0, 1], oldest -> newest. */
  levels: number[];
  variant: "inline" | "pill";
  className?: string;
}

const INLINE_BAR_COUNT = 88;
const PILL_BAR_COUNT = 32;

export default function VoiceWaveform({
  levels,
  variant,
  className,
}: VoiceWaveformProps) {
  const barCount = variant === "inline" ? INLINE_BAR_COUNT : PILL_BAR_COUNT;
  const maxBarPx = variant === "inline" ? 30 : 20;
  const minBarPx = variant === "inline" ? 2 : 2;

  // Right-align recent levels so new speech scrolls smoothly from right to left.
  const padded = new Array<number>(barCount).fill(0);
  const start = Math.max(0, barCount - levels.length);
  const srcStart = Math.max(0, levels.length - barCount);
  for (let i = 0; i < barCount - start; i++) {
    padded[start + i] = levels[srcStart + i] ?? 0;
  }

  const edgeMask =
    variant === "inline"
      ? "linear-gradient(to right, transparent 0%, black 10%, black 90%, transparent 100%)"
      : "linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%)";

  const bars = (
    <div
      className={cn(
        "flex items-center justify-center overflow-hidden select-none",
        variant === "inline" ? "w-full h-10 gap-[3px]" : "h-6 gap-[2px]",
      )}
      style={{
        WebkitMaskImage: edgeMask,
        maskImage: edgeMask,
      }}
      aria-hidden="true"
    >
      {padded.map((lvl, idx) => {
        const clamped = Math.max(0, Math.min(1, lvl));
        const heightPx = Math.round(minBarPx + clamped * (maxBarPx - minBarPx));
        const active = clamped > 0.06;
        return (
          <span
            key={idx}
            className={cn(
              "rounded-full shrink-0 transition-[height,opacity] duration-75",
              variant === "inline" ? "w-[2px]" : "w-[2px]",
              active ? "bg-foreground/90" : "bg-foreground/25",
            )}
            style={{ height: `${heightPx}px` }}
          />
        );
      })}
    </div>
  );

  if (variant === "pill") {
    return (
      <div
        role="status"
        aria-label="Recording voice input"
        data-testid="voice-waveform-pill"
        className={cn(
          "inline-flex items-center justify-center rounded-full border border-border/80 bg-card/95 backdrop-blur-sm px-4 py-1.5 shadow-md",
          className,
        )}
      >
        {bars}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label="Recording voice input"
      data-testid="voice-waveform-inline"
      className={cn("flex-1 min-w-0 flex items-center", className)}
    >
      {bars}
    </div>
  );
}
