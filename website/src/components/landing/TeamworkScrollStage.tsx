import { Fragment, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Maximize2,
  Server,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { TEAMWORK_RELAY_STAGES } from '../../lib/landing';
import { clamp, computeRelayStages } from '../../lib/landingMotion';
import { withBase } from '../../lib/media';

interface TeamworkScrollStageProps {
  onNavigate?: (path: string) => void;
  onInspectDag?: () => void;
}

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11.5px] text-cyan-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function TeamworkScrollStage({ onNavigate, onInspectDag }: TeamworkScrollStageProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [pinnedStageIndex, setPinnedStageIndex] = useState<number | null>(null);
  const [isDesktopSticky, setIsDesktopSticky] = useState(false);

  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http') && !path.startsWith('#')) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqDesktop = window.matchMedia('(min-width: 1024px) and (min-height: 680px)');

    let rafId = 0;

    const update = () => {
      rafId = 0;
      const sticky = mqDesktop.matches && !mqReduce.matches;
      setIsDesktopSticky(sticky);

      if (!sticky) {
        setScrollProgress(1);
        return;
      }

      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const totalScrollable = Math.max(1, rect.height - window.innerHeight);
      const next = clamp(-rect.top / totalScrollable, 0, 1);
      setScrollProgress(next);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(update);
      }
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

  // Allow clicking any step card to spotlight it cleanly on mobile or desktop
  const effectiveProgress =
    pinnedStageIndex !== null
      ? Math.max(scrollProgress, (pinnedStageIndex + 1) / TEAMWORK_RELAY_STAGES.length)
      : scrollProgress;

  const stageStates = computeRelayStages(effectiveProgress);

  const activeStageIndex =
    pinnedStageIndex !== null
      ? pinnedStageIndex
      : Math.max(
          0,
          stageStates.reduce(
            (last, st, idx) => (st.progress > 0.08 ? idx : last),
            0
          )
        );
  const activeStage = TEAMWORK_RELAY_STAGES[activeStageIndex];

  // Progress for the 3 connecting circuit wires between the 4 stages
  const wireProgress = [
    stageStates[1]?.progress ?? 0,
    stageStates[2]?.progress ?? 0,
    stageStates[3]?.progress ?? 0,
  ];

  return (
    <section
      id="teamwork-relay"
      ref={trackRef}
      className="relative border-b border-white/[0.06] bg-[#050811] lg:min-h-[230vh]"
    >
      <div className="relative overflow-hidden py-20 lg:sticky lg:top-14 lg:flex lg:min-h-[calc(100vh-3.5rem)] lg:flex-col lg:justify-center lg:py-10">
        {/* Ambient architectural glow synced to active stage color */}
        <div
          className="pointer-events-none absolute inset-0 transition-all duration-700"
          style={{
            background: `radial-gradient(ellipse 60% 45% at 50% 28%, ${activeStage.accent}18, transparent 70%)`,
          }}
          aria-hidden="true"
        />

        <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          {/* Header Row */}
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                Multi-Model Agent Teamwork &amp; Distributed Fleet
              </p>
              <h2 className="font-display mt-3 text-3xl font-extrabold leading-[1.06] tracking-[-0.035em] text-white sm:text-5xl">
                <span className="block">Mix agents across worktrees</span>
                <span className="-mb-[0.16em] block bg-gradient-to-r from-cyan-300 via-sky-200 to-violet-300 bg-clip-text pb-[0.16em] leading-[1.12] text-transparent">
                  and remote machines.
                </span>
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-zinc-300">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: activeStage.accent,
                    boxShadow: `0 0 10px ${activeStage.accent}`,
                  }}
                />
                <span>
                  Stage {activeStage.step} / 04 · {activeStage.role}
                </span>
              </div>

              <a
                href={withBase('docs/agent-teamwork/')}
                onClick={(e) => handleNav(e, '/docs/agent-teamwork/')}
                className="group inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 transition-colors hover:text-cyan-200"
              >
                Agent Teamwork guide
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>

          {/* ============================================================== */}
          {/* SCROLL-SCRUBBED CIRCUIT RELAY WIRES + 4 STAGE CARDS            */}
          {/* ============================================================== */}
          <div className="relative mt-8 lg:mt-10">
            {/* Desktop SVG Signal Rail connecting all 4 stages */}
            <div className="pointer-events-none mb-4 hidden lg:block" aria-hidden="true">
              <svg viewBox="0 0 1000 34" className="h-8 w-full overflow-visible" fill="none">
                {/* Base tracks */}
                <line
                  x1="125"
                  y1="17"
                  x2="875"
                  y2="17"
                  stroke="rgba(255,255,255,0.09)"
                  strokeWidth="2"
                  strokeDasharray="4 6"
                />

                {/* 3 animated glowing segments */}
                {[
                  { x1: 125, x2: 375, color: '#00d9ff', p: wireProgress[0] },
                  { x1: 375, x2: 625, color: '#10b981', p: wireProgress[1] },
                  { x1: 625, x2: 875, color: '#f59e0b', p: wireProgress[2] },
                ].map((seg, i) => {
                  const len = seg.x2 - seg.x1;
                  const drawn = len * seg.p;
                  return (
                    <g key={`wire-${i}`}>
                      <line
                        x1={seg.x1}
                        y1="17"
                        x2={seg.x1 + drawn}
                        y2="17"
                        stroke={seg.color}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      {seg.p > 0.04 && seg.p < 0.99 && (
                        <circle
                          cx={seg.x1 + drawn}
                          cy="17"
                          r="4.5"
                          fill={seg.color}
                        />
                      )}
                    </g>
                  );
                })}

                {/* 4 Stage Circuit Nodes */}
                {TEAMWORK_RELAY_STAGES.map((stage, i) => {
                  const cx = 125 + i * 250;
                  const st = stageStates[i];
                  const lit = st.progress > 0.08;
                  return (
                    <g key={`node-${stage.id}`}>
                      <circle
                        cx={cx}
                        cy="17"
                        r={lit ? 10 : 7}
                        fill={lit ? `${stage.accent}28` : '#0a0f1c'}
                        stroke={lit ? stage.accent : 'rgba(255,255,255,0.2)'}
                        strokeWidth="2"
                      />
                      <circle
                        cx={cx}
                        cy="17"
                        r="3.5"
                        fill={lit ? stage.accent : 'rgba(255,255,255,0.25)'}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* 4 Interactive Scroll-Lit Stage Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {TEAMWORK_RELAY_STAGES.map((stage, idx) => {
                const st = stageStates[idx];
                const isLit = !isDesktopSticky || st.progress > 0.08 || pinnedStageIndex === idx;
                const isCurrent = activeStageIndex === idx;

                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() =>
                      setPinnedStageIndex((prev) => (prev === idx ? null : idx))
                    }
                    className="group relative flex flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-300"
                    style={{
                      opacity: isLit ? 1 : 0.42,
                      transform: isCurrent
                        ? 'translate3d(0, -4px, 0)'
                        : isLit
                          ? 'translate3d(0, 0, 0)'
                          : 'translate3d(0, 10px, 0)',
                      borderColor: isCurrent
                        ? `${stage.accent}99`
                        : isLit
                          ? 'rgba(255,255,255,0.12)'
                          : 'rgba(255,255,255,0.06)',
                      backgroundColor: isCurrent ? '#0e1527' : '#090e1a',
                      boxShadow: isCurrent
                        ? `0 22px 48px -18px rgba(0,0,0,0.85), 0 0 32px ${stage.accent}26`
                        : '0 14px 30px -18px rgba(0,0,0,0.75)',
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
                          style={{
                            color: stage.accent,
                            backgroundColor: `${stage.accent}1a`,
                          }}
                        >
                          {stage.step} · {stage.role}
                        </span>
                        {st.isComplete ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            style={{ color: stage.accent }}
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor: isLit ? stage.accent : '#3f3f46',
                            }}
                          />
                        )}
                      </div>

                      {/* Machine / Topology Target Badge */}
                      <div className="mt-3 inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                        {idx === 1 ? (
                          <GitBranch className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                        ) : idx === 2 ? (
                          <Server className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        ) : idx === 3 ? (
                          <Smartphone className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                        )}
                        <span className="text-zinc-200">{stage.machine}</span>
                      </div>

                      <h3 className="mt-2.5 text-[15px] font-semibold leading-snug text-zinc-100">
                        {stage.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                        {renderInlineCode(stage.detail)}
                      </p>
                    </div>

                    {/* Assigned ACP Agents + Live Progress Bar */}
                    <div className="mt-4 space-y-2.5 border-t border-white/[0.07] pt-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {stage.agents.map((ag) => (
                          <span
                            key={`${stage.id}-${ag.name}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-black/40 px-2 py-1 text-[11px] font-medium text-zinc-200"
                          >
                            <img
                              src={withBase(ag.icon)}
                              alt=""
                              width={14}
                              height={14}
                              className={`h-3.5 w-3.5 object-contain ${
                                ag.monochrome ? 'invert' : ''
                              }`}
                            />
                            <span>{ag.name}</span>
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center justify-between font-mono text-[10.5px]">
                        <span style={{ color: isLit ? stage.accent : '#71717a' }}>
                          {stage.statusText}
                        </span>
                        <span className="text-zinc-500">{stage.machineBadge}</span>
                      </div>

                      {/* Scroll-driven bar inside each card */}
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full transition-[width] duration-150"
                          style={{
                            width: `${Math.round((isDesktopSticky ? st.progress : 1) * 100)}%`,
                            backgroundColor: stage.accent,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Execution Graph (DAG) Visual Banner Below the Relay */}
          <div className="mt-6 grid grid-cols-1 items-center gap-5 rounded-2xl border border-white/[0.09] bg-[#0a0f1d]/90 p-4 sm:p-5 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-violet-300">
                Real Execution Graph (DAG)
              </p>
              <h3 className="font-display mt-1.5 text-lg font-bold text-white sm:text-xl">
                Watch every parallel branch, rework loop, and remote worker live.
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
                Enable <strong className="text-zinc-200">Auto Team</strong> or customize every role
                to target a different ACP agent, reasoning effort, and pinned SSH / Docker worker
                node. Crash-resilient Resume UI picks up right where you left off.
              </p>
              <div className="mt-3.5 flex flex-wrap items-center gap-3">
                {onInspectDag && (
                  <button
                    type="button"
                    onClick={onInspectDag}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:border-cyan-300/60 hover:bg-cyan-500/20"
                  >
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Inspect DAG Screenshot
                  </button>
                )}
                <a
                  href={withBase('docs/remote-workers/')}
                  onClick={(e) => handleNav(e, '/docs/remote-workers/')}
                  className="group inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
                >
                  Remote Workers docs
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </a>
              </div>
            </div>

            <div className="lg:col-span-7">
              <button
                type="button"
                onClick={onInspectDag}
                className="group relative block w-full overflow-hidden rounded-xl border border-white/[0.1] bg-[#060b14] text-left shadow-2xl transition-transform duration-300 hover:scale-[1.01]"
                aria-label="Inspect Agent Teamwork Execution Graph screenshot in full screen"
              >
                <img
                  src={withBase('media/shot-teamwork-drawer-dag.png')}
                  alt="Helix Agent Teamwork Execution Graph DAG showing parallel git worktrees and live task cards"
                  width={2560}
                  height={1440}
                  loading="lazy"
                  className="block aspect-[16/8.6] w-full object-cover object-top transition-opacity duration-200 group-hover:opacity-95"
                />
                <span className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-lg border border-white/[0.15] bg-black/75 px-2.5 py-1 font-mono text-[10.5px] text-zinc-200 backdrop-blur-md">
                  <Maximize2 className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                  Click to expand
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
