import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Download, ExternalLink, Terminal } from 'lucide-react';
import {
  createFallbackReleaseDownloads,
  detectBrowserPlatform,
  detectBrowserPlatformSync,
  fetchLatestReleaseDownloads,
  getAlsoForSummary,
  getDownloadOption,
  getDropdownOptions,
  type DownloadOption,
  type DownloadPlatformId,
  type OsFamily,
  type ResolvedReleaseDownloads,
} from '../lib/downloads';

interface DownloadButtonProps {
  /** Alignment of the trigger caption and dropdown popover relative to the button */
  align?: 'center' | 'left';
  /** Button size variant */
  size?: 'md' | 'lg';
  /** Show a quick link to the #quickstart terminal install scripts inside the dropdown footer */
  showScriptsLink?: boolean;
  /** Optional sibling CTA buttons rendered on the same horizontal row as the primary download button */
  secondaryActions?: ReactNode;
  /** Optional subtle link rendered beside the "Also for ..." caption below the button row */
  captionExtra?: ReactNode;
  /** Optional extra className on the outer wrapper */
  className?: string;
}

function PlatformIcon({ osFamily, className = 'h-4 w-4' }: { osFamily: OsFamily; className?: string }) {
  if (osFamily === 'windows') {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M1.5 2.75 7.25 1.9v5.45H1.5V2.75Zm6.6-.98L14.5.85v6.5H8.1V1.77ZM1.5 8.65h5.75v5.45L1.5 13.25V8.65Zm6.6 0h6.4v6.5l-6.4-.92V8.65Z" />
      </svg>
    );
  }
  if (osFamily === 'macos') {
    return (
      <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
        <path d="M11.18 8.33c-.02-1.57 1.28-2.33 1.34-2.37-.73-1.07-1.87-1.22-2.27-1.24-.96-.1-1.89.57-2.38.57-.49 0-1.25-.55-2.06-.54-1.06.02-2.04.62-2.58 1.56-1.1 1.91-.28 4.74.79 6.29.52.76 1.15 1.61 1.97 1.58.79-.03 1.09-.51 2.05-.51.96 0 1.23.51 2.06.49.85-.01 1.39-.77 1.91-1.53.6-.88.85-1.73.86-1.78-.02-.01-1.67-.64-1.69-2.52ZM9.62 3.7c.44-.53.73-1.27.65-2-.63.03-1.4.42-1.85.95-.4.46-.75 1.21-.66 1.92.7.05 1.42-.35 1.86-.87Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
      <path d="M8 1.25c-1.55 0-2.6 1.18-2.6 2.9 0 .74.14 1.4.02 2.08-.17.92-.92 1.82-1.42 2.8-.42.83-.58 1.75-.32 2.55.2.63.62 1.05 1.14 1.25-.23.3-.27.7-.05 1.02.27.38.82.55 1.5.55.58 0 1.05-.18 1.38-.42.22.04.47.04.7 0 .33.24.8.42 1.38.42.68 0 1.23-.17 1.5-.55.22-.32.18-.72-.05-1.02.52-.2.94-.62 1.14-1.25.26-.8.1-1.72-.32-2.55-.5-.98-1.25-1.88-1.42-2.8-.12-.68.02-1.34.02-2.08 0-1.72-1.05-2.9-2.6-2.9Zm-1.02 2.9c.28 0 .5.27.5.6s-.22.6-.5.6-.5-.27-.5-.6.22-.6.5-.6Zm2.04 0c.28 0 .5.27.5.6s-.22.6-.5.6-.5-.27-.5-.6.22-.6.5-.6ZM8 5.25c.62 0 1.12.24 1.12.52 0 .27-.5.58-1.12.58s-1.12-.31-1.12-.58c0-.28.5-.52 1.12-.52Zm0 2.05c1.12 0 1.98 1.12 1.98 2.75 0 1.38-.68 2.35-1.98 2.35s-1.98-.97-1.98-2.35c0-1.63.86-2.75 1.98-2.75Z" />
    </svg>
  );
}

export function DownloadButton({
  align = 'center',
  size = 'md',
  showScriptsLink = true,
  secondaryActions,
  captionExtra,
  className = '',
}: DownloadButtonProps) {
  const [detectedPlatform, setDetectedPlatform] = useState<DownloadPlatformId | null>(null);
  const [release, setRelease] = useState<ResolvedReleaseDownloads>(() =>
    createFallbackReleaseDownloads()
  );
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    const syncPlatform = detectBrowserPlatformSync();
    if (syncPlatform) {
      setDetectedPlatform(syncPlatform);
    }

    detectBrowserPlatform().then((refined) => {
      if (active && refined) {
        setDetectedPlatform(refined);
      }
    });

    fetchLatestReleaseDownloads().then((resolved) => {
      if (active) {
        setRelease(resolved);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const primaryOption: DownloadOption | null = detectedPlatform
    ? getDownloadOption(detectedPlatform)
    : null;
  const primaryLabel = primaryOption ? primaryOption.primaryLabel : 'Download Helix';
  const primaryHref = primaryOption ? release.urls[primaryOption.id] : release.releaseUrl;
  const isPrimaryDirect = primaryOption ? release.directFlags[primaryOption.id] : false;
  const alsoForText = getAlsoForSummary(detectedPlatform);
  const dropdownOptions = getDropdownOptions(detectedPlatform);

  const buttonSizeClasses =
    size === 'lg'
      ? 'px-6 py-3 text-sm rounded-xl'
      : 'px-4 py-2 text-xs sm:px-5 sm:py-2.5 sm:text-sm rounded-xl';

  const alignWrapper = align === 'left' ? 'items-start' : 'items-center';
  const alignRow = align === 'left' ? 'justify-start' : 'justify-center';
  const alignPopover = align === 'left' ? 'left-0' : 'left-1/2 -translate-x-1/2';

  return (
    <div ref={containerRef} className={`relative inline-flex flex-col ${alignWrapper} ${className}`}>
      <div className={`flex flex-wrap items-center gap-2.5 ${alignRow}`}>
        <a
          href={primaryHref}
          target={isPrimaryDirect ? undefined : '_blank'}
          rel={isPrimaryDirect ? undefined : 'noopener noreferrer'}
          className={`inline-flex items-center justify-center gap-2 border border-transparent bg-gradient-to-b from-white to-zinc-200 font-semibold text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.5),0_0_30px_rgba(0,217,255,0.26)] transition-all duration-150 hover:scale-[1.02] hover:from-white hover:to-white ${buttonSizeClasses}`}
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{primaryLabel}</span>
        </a>
        {secondaryActions}
      </div>

      <div className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-400 ${alignRow}`}>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-zinc-400 transition-colors duration-150 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
        >
          <span>{alsoForText}</span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-cyan-300' : ''}`}
            aria-hidden="true"
          />
        </button>
        {captionExtra && (
          <>
            <span className="text-zinc-600" aria-hidden="true">
              ·
            </span>
            {captionExtra}
          </>
        )}
      </div>

      {open && (
        <div
          role="menu"
          aria-label="Download Helix for other platforms"
          className={`absolute top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0b101d]/95 p-1.5 text-left shadow-[0_24px_60px_rgba(0,0,0,0.85),0_0_32px_rgba(0,217,255,0.14)] backdrop-blur-xl ${alignPopover}`}
        >
          <div className="space-y-0.5">
            {dropdownOptions.map((option) => {
              const href = release.urls[option.id];
              const isDirect = release.directFlags[option.id];
              return (
                <a
                  key={option.id}
                  role="menuitem"
                  href={href}
                  target={isDirect ? undefined : '_blank'}
                  rel={isDirect ? undefined : 'noopener noreferrer'}
                  onClick={() => setOpen(false)}
                  className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors duration-150 hover:bg-white/[0.07]"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition-colors group-hover:border-cyan-400/35 group-hover:text-cyan-300">
                    <PlatformIcon osFamily={option.osFamily} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold leading-tight text-zinc-100 group-hover:text-white">
                      {option.menuTitle}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-tight text-zinc-400">
                      {option.menuSubtitle}
                    </span>
                  </span>
                  <Download
                    className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition-colors group-hover:text-cyan-300"
                    aria-hidden="true"
                  />
                </a>
              );
            })}
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-white/[0.08] px-2.5 pt-2 pb-1 text-[11px]">
            <a
              role="menuitem"
              href={release.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 font-medium text-zinc-400 transition-colors hover:text-cyan-300"
            >
              <span>{release.version ? `All ${release.version} assets` : 'All releases'}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            {showScriptsLink && (
              <a
                role="menuitem"
                href="#quickstart"
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1 font-medium text-zinc-400 transition-colors hover:text-cyan-300"
              >
                <Terminal className="h-3 w-3" aria-hidden="true" />
                <span>Install scripts</span>
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
