import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface LightboxProps {
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

export function Lightbox({ src, alt, caption, onClose }: LightboxProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] max-w-6xl overflow-hidden rounded-2xl border border-white/[0.12] bg-surface-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
          <kbd className="hidden sm:inline-flex items-center rounded-md border border-white/[0.12] bg-surface-950/85 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
            ESC
          </kbd>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/[0.12] bg-surface-950/85 p-1.5 text-zinc-200 transition-colors duration-150 hover:border-white/[0.24] hover:bg-surface-800 hover:text-white"
            aria-label="Close image preview"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <img
          src={src}
          alt={alt}
          className="mx-auto max-h-[82vh] w-auto max-w-full object-contain"
        />
        {caption && (
          <div className="border-t border-white/[0.08] bg-surface-925/95 px-5 py-3 text-xs sm:text-sm text-zinc-300">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}
