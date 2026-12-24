import { useEffect, useRef } from 'react';
import { clamp } from '../../lib/landingMotion';

/**
 * Razor-thin luminous scroll progress line anchored cleanly beneath the sticky Navbar.
 * Updates transform scaleX directly in rAF for zero React re-renders during scroll.
 */
export function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId = 0;

    const update = () => {
      rafId = 0;
      const bar = barRef.current;
      if (!bar) return;
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const progress = clamp(window.scrollY / maxScroll, 0, 1);
      bar.style.transform = `scaleX(${progress.toFixed(4)})`;
    };

    const schedule = () => {
      if (!rafId) rafId = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-14 z-40 h-[2px] bg-white/[0.04]"
      aria-hidden="true"
    >
      <div
        ref={barRef}
        className="h-full origin-left bg-gradient-to-r from-[#00d9ff] via-[#38bdf8] to-[#8b5cf6] shadow-[0_0_12px_rgba(0,217,255,0.7)]"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
}
