import { Send } from "lucide-react";
import { cn } from "../lib/utils";

export interface OriginLike {
  origin_platform?: string | null;
  originPlatform?: string | null;
  origin_connector_id?: string | null;
  originConnectorId?: string | null;
}

export function getOriginPlatform(
  item?: OriginLike | null,
): string | null {
  if (!item) return null;
  const raw = item.originPlatform ?? item.origin_platform ?? null;
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isTelegramOrigin(item?: OriginLike | null): boolean {
  return getOriginPlatform(item) === "telegram";
}

interface OriginPlatformBadgeProps {
  platform?: string | null;
  compact?: boolean;
  iconOnly?: boolean;
  className?: string;
  testId?: string;
}

export default function OriginPlatformBadge({
  platform,
  compact = false,
  iconOnly = false,
  className,
  testId,
}: OriginPlatformBadgeProps) {
  const normalized = platform?.trim().toLowerCase();
  if (!normalized) return null;

  const isTelegram = normalized === "telegram";
  const label = isTelegram
    ? "Telegram"
    : normalized.charAt(0).toUpperCase() + normalized.slice(1);
  const title = `Originated from ${label}`;

  return (
    <span
      data-testid={testId ?? `origin-badge-${normalized}`}
      data-origin-platform={normalized}
      title={title}
      aria-label={title}
      className={cn(
        "inline-flex items-center gap-1 rounded border font-medium shrink-0",
        isTelegram
          ? "border-sky-500/35 bg-sky-500/10 text-sky-600 dark:text-sky-400"
          : "border-border bg-muted/60 text-muted-foreground",
        iconOnly
          ? "px-1 py-0.5 text-[10px]"
          : compact
            ? "px-1.5 py-0 text-[9.5px] leading-tight"
            : "px-1.5 py-0 text-[10px] leading-tight",
        className,
      )}
    >
      <Send
        className={cn(
          "shrink-0",
          compact || iconOnly ? "h-2.5 w-2.5" : "h-2.5 w-2.5",
        )}
        aria-hidden="true"
      />
      {!iconOnly && <span>{label}</span>}
    </span>
  );
}
