import { useEffect } from 'react';
import { X } from 'lucide-react';

interface LightboxProps {
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

export function Lightbox({ src, alt, caption, onClose }: LightboxProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] max-w-6xl overflow-hidden rounded-2xl border border-slate-700/80 bg-surface-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 rounded-full bg-surface-950/80 p-2 text-slate-200 hover:bg-slate-800 hover:text-white transition-colors"
          aria-label="Close image preview"
        >
          <X className="h-5 w-5" />
        </button>
        <img
          src={src}
          alt={alt}
          className="max-h-[82vh] w-auto max-w-full object-contain mx-auto"
        />
        {caption && (
          <div className="border-t border-slate-800 bg-surface-950/90 px-5 py-3 text-sm text-slate-300">
            {caption}
          </div>
        )}
      </div>
    </div>
  );
}
