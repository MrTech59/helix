import { useEffect, useRef, useState, type ReactNode } from 'react';

interface ScrollRevealProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  yOffset?: number;
}

/**
 * Progressive scroll-reveal wrapper that stays visible during SSR and when reduced motion is preferred,
 * and smoothly glides below-the-fold elements into view as the visitor scrolls.
 */
export function ScrollReveal({
  children,
  className = '',
  delayMs = 0,
  yOffset = 24,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(true);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setRevealed(true);
      return;
    }

    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    // Elements already inside or above the viewport remain immediately visible
    if (rect.top < window.innerHeight * 0.94) {
      setRevealed(true);
      return;
    }

    setArmed(true);
    setRevealed(false);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={
        armed
          ? {
              opacity: revealed ? 1 : 0,
              transform: revealed ? 'translate3d(0, 0, 0)' : `translate3d(0, ${yOffset}px, 0)`,
              transition: `opacity 680ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms, transform 720ms cubic-bezier(0.22, 1, 0.36, 1) ${delayMs}ms`,
              willChange: revealed ? 'auto' : 'opacity, transform',
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}
