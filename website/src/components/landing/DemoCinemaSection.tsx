import {
  Fragment,
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ArrowRight, Check, Film, Play } from 'lucide-react';
import { VideoEmbed } from '../VideoEmbed';
import { HERO_DATA, PROMO_CHAPTERS, SOLUTION_PILLARS } from '../../lib/landing';
import { computeCenteredScrollTop } from '../../lib/landingMotion';
import { getCaptionVttPath, getMediaAsset, withBase } from '../../lib/media';
import { ScrollReveal } from './ScrollReveal';

export interface DemoCinemaHandle {
  focusAndPlayPromo: () => void;
}

interface DemoCinemaSectionProps {
  onNavigate?: (path: string) => void;
}

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[12px] text-cyan-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export const DemoCinemaSection = forwardRef<DemoCinemaHandle, DemoCinemaSectionProps>(
  function DemoCinemaSection({ onNavigate }, ref) {
    const promoSectionRef = useRef<HTMLDivElement>(null);
    const promoFigureRef = useRef<HTMLElement>(null);
    const promoVideoRef = useRef<HTMLVideoElement>(null);
    const [activeChapter, setActiveChapter] = useState<number>(0);

    const promoAsset = getMediaAsset(HERO_DATA.videoFilename);

    const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
      if (onNavigate && !path.startsWith('http') && !path.startsWith('#')) {
        e.preventDefault();
        onNavigate(path);
      }
    };

    const startPlayback = useCallback((video: HTMLVideoElement) => {
      const attempt = video.play();
      if (attempt && typeof attempt.catch === 'function') {
        attempt.catch(() => {
          // If the browser blocks unmuted autoplay, retry muted so the promo still plays immediately
          video.muted = true;
          const fallback = video.play();
          if (fallback && typeof fallback.catch === 'function') {
            fallback.catch(() => {});
          }
        });
      }
    }, []);

    const focusAndPlayPromo = useCallback(() => {
      const section = promoSectionRef.current;
      const figure = promoFigureRef.current;
      const video = promoVideoRef.current;

      if (typeof window !== 'undefined' && section) {
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const navHeight = 56;
        const availHeight = Math.max(1, window.innerHeight - navHeight);
        const sectionRect = section.getBoundingClientRect();

        // Center the full promo cinema block (heading + chapters + video) if it fits in the viewport;
        // otherwise center the video player figure itself so the entire player is guaranteed visible.
        const targetRect =
          sectionRect.height <= availHeight || !figure
            ? sectionRect
            : figure.getBoundingClientRect();

        const targetTop = computeCenteredScrollTop(
          window.scrollY + targetRect.top,
          targetRect.height,
          window.innerHeight,
          navHeight,
          12
        );

        window.scrollTo({
          top: targetTop,
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }

      if (video) {
        try {
          if (video.ended) {
            video.currentTime = 0;
          }
          startPlayback(video);
        } catch {
          // Ignore playback errors in non-media environments
        }
      }
    }, [startPlayback]);

    useImperativeHandle(ref, () => ({ focusAndPlayPromo }), [focusAndPlayPromo]);

    const jumpToChapter = (chapterIndex: number, timeSec: number) => {
      setActiveChapter(chapterIndex);
      const video = promoVideoRef.current;
      if (!video) return;
      try {
        video.currentTime = timeSec;
        startPlayback(video);
      } catch {
        // Ignore seek errors before metadata loads
      }
    };

    const handleTimeUpdate = (event: React.SyntheticEvent<HTMLVideoElement>) => {
      const current = event.currentTarget.currentTime;
      let matched = 0;
      for (let i = 0; i < PROMO_CHAPTERS.length; i++) {
        if (current >= PROMO_CHAPTERS[i].timeSec - 0.25) {
          matched = i;
        }
      }
      if (matched !== activeChapter) {
        setActiveChapter(matched);
      }
    };

    return (
      <section
        id="demos"
        className="relative overflow-hidden border-b border-white/[0.06] bg-[#050811] py-16 sm:py-20"
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_55%_45%_at_50%_0%,rgba(56,189,248,0.12),transparent_75%)]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          {/* ================================================================ */}
          {/* LAUNCH PROMO CINEMA WITH INTERACTIVE CHAPTER JUMP BAR            */}
          {/* ================================================================ */}
          <div id="promo-cinema" ref={promoSectionRef} className="scroll-mt-16">
            <div className="mx-auto max-w-2xl text-center">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                68-Second Launch Promo
              </p>
              <h2 className="font-display mt-2 text-2xl font-extrabold leading-[1.08] tracking-[-0.035em] text-white sm:text-4xl">
                See Helix in full motion.
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Jump directly to any scene: unified ACP orbit &amp; collapse, offline Parakeet v3
                voice dictation, AI Theme Designer, and multi-model Agent Teamwork.
              </p>
            </div>

            {/* Interactive Chapter Jump Pills */}
            <div className="mx-auto mt-3.5 flex max-w-5xl flex-wrap items-center justify-center gap-1.5">
              {PROMO_CHAPTERS.map((chap, idx) => {
                const isActive = activeChapter === idx;
                return (
                  <button
                    key={chap.label}
                    type="button"
                    onClick={() => jumpToChapter(idx, chap.timeSec)}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all duration-150"
                    style={{
                      borderColor: isActive ? `${chap.accent}aa` : 'rgba(255,255,255,0.09)',
                      backgroundColor: isActive ? `${chap.accent}1c` : 'rgba(255,255,255,0.03)',
                      color: isActive ? '#f8fafc' : '#a1a1aa',
                    }}
                  >
                    <Play
                      className="h-2.5 w-2.5 shrink-0 fill-current"
                      style={{ color: chap.accent }}
                      aria-hidden="true"
                    />
                    <span className="font-mono text-[10px]" style={{ color: chap.accent }}>
                      {chap.timeLabel}
                    </span>
                    <span>{chap.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Promo Cinema Video Container (viewport-height aware so the full section fits on desktop & laptop screens) */}
            <div
              className="relative isolate mx-auto mt-4 w-full"
              style={{ maxWidth: 'min(100%, min(920px, max(480px, calc((100vh - 320px) * 16 / 9))))' }}
            >
              <div
                className="pointer-events-none absolute -inset-x-6 -inset-y-4 -z-10 rounded-3xl bg-gradient-to-r from-cyan-500/20 via-violet-500/15 to-cyan-500/20 opacity-70 blur-2xl"
                aria-hidden="true"
              />
              <figure
                ref={promoFigureRef}
                className="overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0a0f1c] shadow-[0_28px_80px_-18px_rgba(0,0,0,0.85)] ring-1 ring-inset ring-white/[0.06]"
              >
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0d1221] px-4 py-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-400/55" />
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400/55" />
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/55" />
                    </div>
                    <span className="truncate font-mono text-[11px] text-zinc-300">
                      helix / launch-promo.mp4
                    </span>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    <Film className="h-3 w-3 text-cyan-400" aria-hidden="true" />
                    {promoAsset?.durationSec
                      ? `${Math.round(promoAsset.durationSec)}s · 1080p MP4`
                      : '1080p MP4'}
                  </span>
                </div>

                <div className="relative aspect-video w-full bg-[#050811]">
                  <video
                    ref={promoVideoRef}
                    className="block h-full w-full object-contain"
                    controls
                    playsInline
                    preload="metadata"
                    poster={withBase(`media/${HERO_DATA.posterFilename}`)}
                    aria-label={promoAsset?.alt || HERO_DATA.caption}
                    onTimeUpdate={handleTimeUpdate}
                    onLoadedMetadata={(event) => {
                      for (const track of Array.from(event.currentTarget.textTracks)) {
                        track.mode = 'disabled';
                      }
                    }}
                  >
                    <source src={withBase(`media/${HERO_DATA.videoFilename}`)} type="video/mp4" />
                    <track
                      kind="captions"
                      src={getCaptionVttPath(HERO_DATA.videoFilename)}
                      srcLang="en"
                      label="English captions"
                    />
                    Your browser does not support HTML5 video playback.
                  </video>
                </div>

                <figcaption className="border-t border-white/[0.07] bg-[#0a0f1c]/90 px-4 py-2.5 text-xs leading-relaxed text-zinc-400">
                  {HERO_DATA.caption}
                </figcaption>
              </figure>
            </div>
          </div>

        {/* ================================================================ */}
        {/* THREE CORE ARCHITECTURE PILLARS + REAL PRODUCT DEMO VIDEOS       */}
        {/* ================================================================ */}
        <div className="mt-28 sm:mt-36">
          <ScrollReveal>
            <div className="mx-auto max-w-2xl text-center">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                Deep-Dive Walkthroughs
              </p>
              <h2 className="font-display mt-3 text-3xl font-extrabold leading-[1.08] tracking-[-0.03em] text-white sm:text-4xl">
                Three pillars. One local-first harness.
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400 sm:text-base">
                SQLite-backed, ACP-native, and built for real engineering workflows, from solo edits
                to distributed agent teams.
              </p>
            </div>
          </ScrollReveal>

          <div className="mt-16 space-y-24 lg:mt-20 lg:space-y-32">
            {SOLUTION_PILLARS.map((pillar, idx) => {
              const isReversed = idx % 2 === 1;
              return (
                <ScrollReveal key={pillar.id} delayMs={40}>
                  <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
                    <div className={`lg:col-span-5 ${isReversed ? 'lg:order-2' : ''}`}>
                      <span className="inline-flex items-center rounded-full border border-cyan-400/25 bg-cyan-500/[0.08] px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-cyan-300">
                        {pillar.badge}
                      </span>
                      <h3 className="font-display mt-4 text-2xl font-bold tracking-[-0.025em] text-white sm:text-[1.75rem]">
                        {pillar.title}
                      </h3>
                      <p className="mt-3 text-sm leading-relaxed text-zinc-400 sm:text-[15px]">
                        {renderInlineCode(pillar.intro)}
                      </p>

                      <ul className="mt-6 space-y-3.5">
                        {pillar.bullets.map((bullet) => (
                          <li key={bullet.label} className="flex items-start gap-3">
                            <span
                              className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-cyan-400/35 bg-cyan-400/10 text-cyan-300"
                              aria-hidden="true"
                            >
                              <Check className="h-2.5 w-2.5" />
                            </span>
                            <div className="text-sm leading-relaxed text-zinc-400">
                              <strong className="font-medium text-zinc-100">{bullet.label}:</strong>{' '}
                              {renderInlineCode(bullet.text)}
                            </div>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-7">
                        <a
                          href={withBase(`docs/${pillar.docSlug}/`)}
                          onClick={(e) => handleNav(e, `/docs/${pillar.docSlug}/`)}
                          className="group inline-flex items-center gap-1.5 text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                        >
                          Explore {pillar.guideLabel} guide
                          <ArrowRight
                            className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </a>
                      </div>
                    </div>

                    <div className={`lg:col-span-7 ${isReversed ? 'lg:order-1' : ''}`}>
                      <VideoEmbed
                        videoFilename={pillar.videoFilename}
                        posterFilename={pillar.posterFilename}
                        title={pillar.title}
                      />
                    </div>
                  </div>
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
});
