import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Github,
  Layers,
  PlayCircle,
  Smartphone,
  Terminal,
  Users,
  XCircle,
} from 'lucide-react';
import { CopyButton } from '../components/CopyButton';
import { VideoEmbed } from '../components/VideoEmbed';
import { DOC_ARTICLES } from '../lib/docs';
import {
  AGITATION_ITEMS,
  CAPABILITIES,
  FAQS,
  HERO_DATA,
  PROBLEM_ITEMS,
  QUICKSTART_CODE,
  RELEASES_URL,
  SOLUTION_PILLARS,
} from '../lib/landing';
import { withBase } from '../lib/media';

interface LandingPageProps {
  onNavigate?: (path: string) => void;
}

const PILLAR_ICONS = [Layers, Users, Smartphone];

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http') && !path.startsWith('#')) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <main>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/80 bg-gradient-to-b from-surface-900 via-surface-950 to-surface-950">
        <div
          className="pointer-events-none absolute inset-x-0 -top-40 h-[500px] bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.18),transparent_65%)]"
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-14 sm:px-6 lg:px-8 lg:pt-14 lg:pb-16">
          <div className="mx-auto max-w-4xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand-500/30 bg-brand-500/10 px-3.5 py-1 text-xs font-medium text-brand-300 mb-6">
              <span className="h-2 w-2 rounded-full bg-brand-400 animate-pulse" />
              {HERO_DATA.eyebrow}
            </div>
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.1]">
              {HERO_DATA.headline}
            </h1>
            <p className="mx-auto mt-6 max-w-3xl text-base sm:text-lg leading-relaxed text-slate-300">
              {HERO_DATA.subheadline}
            </p>

            {/* CTAs */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <a
                href={withBase(`docs/${HERO_DATA.primaryCta.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${HERO_DATA.primaryCta.slug}/`)}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-sm sm:text-base font-semibold text-white shadow-lg shadow-brand-600/25 hover:bg-brand-500 transition-all"
              >
                {HERO_DATA.primaryCta.label}
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href={HERO_DATA.secondaryCta.href}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-6 py-3 text-sm sm:text-base font-semibold text-slate-100 hover:border-slate-600 hover:bg-slate-800 transition-all"
              >
                <PlayCircle className="h-4 w-4 text-brand-400" />
                {HERO_DATA.secondaryCta.label}
              </a>
              <a
                href={HERO_DATA.tertiaryCta.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-transparent px-5 py-3 text-sm sm:text-base font-medium text-slate-300 hover:border-slate-700 hover:text-white transition-all"
              >
                <Github className="h-4 w-4" />
                {HERO_DATA.tertiaryCta.label}
              </a>
            </div>

            {/* Stack pills */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
              {HERO_DATA.stackBadges.map((badge) => (
                <span
                  key={badge}
                  className="rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-xs font-mono text-slate-400"
                >
                  {badge}
                </span>
              ))}
            </div>
          </div>

          {/* Hero Video */}
          <div className="mx-auto mt-8 max-w-4xl">
            <VideoEmbed
              videoFilename={HERO_DATA.videoFilename}
              posterFilename={HERO_DATA.posterFilename}
              caption={HERO_DATA.caption}
              title="Helix Unified Multi-Harness Workspace Demo"
            />
          </div>
        </div>
      </section>

      {/* Problem Section */}
      <section className="border-b border-slate-800/80 bg-surface-950 py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-rose-400">
              The Problem
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Fragmented AI Coding Harnesses
            </h2>
            <p className="mt-3 text-base text-slate-400 leading-relaxed">
              Every AI coding agent ships its own terminal UI, its own config format, its own
              session history, and its own quirks. When your workflow spans multiple models and
              harnesses, your tools work against you.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {PROBLEM_ITEMS.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-800/90 bg-surface-900/60 p-6"
              >
                <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400">
                  <XCircle className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Agitation Section */}
      <section className="border-b border-slate-800/80 bg-surface-900/40 py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              Why It Matters
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Where Your Time Actually Goes
            </h2>
            <p className="mt-3 text-base text-slate-400 leading-relaxed">
              Fragmentation is not just an annoyance—it quietly taxes every engineering task.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {AGITATION_ITEMS.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl border border-amber-500/20 bg-gradient-to-b from-amber-500/[0.05] to-surface-900/60 p-6"
              >
                <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Solution: Three Core Pillars + Video Demos */}
      <section id="demos" className="border-b border-slate-800/80 bg-surface-950 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">
              The Solution
            </p>
            <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Helix’s Three Core Pillars
            </h2>
            <p className="mt-3 text-base text-slate-400 leading-relaxed">
              Helix replaces scattered CLIs and one-off wrappers with a{' '}
              <strong className="text-slate-200">
                local-first, SQLite-backed ACP (Agent Client Protocol) harness
              </strong>{' '}
              built for real engineering workflows.
            </p>
          </div>

          <div className="mt-16 space-y-24">
            {SOLUTION_PILLARS.map((pillar, idx) => {
              const Icon = PILLAR_ICONS[idx] || Layers;
              const isReversed = idx % 2 === 1;

              return (
                <div
                  key={pillar.id}
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12"
                >
                  <div className={`lg:col-span-5 ${isReversed ? 'lg:order-2' : ''}`}>
                    <div className="inline-flex items-center gap-2 rounded-full border border-brand-500/30 bg-brand-500/10 px-3 py-1 text-xs font-semibold text-brand-300">
                      <Icon className="h-3.5 w-3.5" />
                      {pillar.badge}
                    </div>
                    <h3 className="mt-4 text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {pillar.title}
                    </h3>
                    <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-300">
                      {pillar.intro}
                    </p>

                    <ul className="mt-6 space-y-4">
                      {pillar.bullets.map((bullet) => (
                        <li key={bullet.label} className="flex items-start gap-3">
                          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
                          <div className="text-sm leading-relaxed text-slate-300">
                            <strong className="text-white">{bullet.label}:</strong> {bullet.text}
                          </div>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-7">
                      <a
                        href={withBase(`docs/${pillar.docSlug}/`)}
                        onClick={(e) => handleNav(e, `/docs/${pillar.docSlug}/`)}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-brand-400 hover:text-brand-300 transition-colors"
                      >
                        Read configuration guide
                        <ArrowRight className="h-4 w-4" />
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
              );
            })}
          </div>
        </div>
      </section>

      {/* Capabilities Matrix */}
      <section
        id="capabilities"
        className="border-b border-slate-800/80 bg-surface-900/40 py-20 sm:py-24"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">
              Complete Harness
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
              Built for Deep Engineering Workflows
            </h2>
            <p className="mt-3 text-base text-slate-400">
              Everything you need to configure projects, memory, MCP servers, browser automation,
              and permissions in one place.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
            {CAPABILITIES.map((row) => (
              <div
                key={row.capability}
                className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-surface-950/70 p-5 hover:border-slate-700 transition-colors"
              >
                <h3 className="text-base font-semibold text-white">{row.capability}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{row.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Help Center Guides Grid */}
      <section className="border-b border-slate-800/80 bg-surface-950 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">
                Help Center
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
                In-Depth Configuration Guides
              </h2>
              <p className="mt-2 text-base text-slate-400">
                Step-by-step walkthroughs with real screenshots, CLI flags, and embedded demos.
              </p>
            </div>
            <a
              href={withBase('docs/getting-started/')}
              onClick={(e) => handleNav(e, '/docs/getting-started/')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-brand-400 hover:text-brand-300 shrink-0"
            >
              <BookOpen className="h-4 w-4" />
              Browse all docs
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {DOC_ARTICLES.map((doc) => (
              <a
                key={doc.slug}
                href={withBase(`docs/${doc.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${doc.slug}/`)}
                className="group flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-surface-900/60 p-6 hover:border-brand-500/50 hover:bg-surface-900 transition-all"
              >
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="rounded-md bg-brand-500/10 px-2.5 py-0.5 font-medium text-brand-300 border border-brand-500/20">
                      {doc.category}
                    </span>
                    <span className="text-slate-500">{doc.readingTime}</span>
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-white group-hover:text-brand-300 transition-colors">
                    {doc.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{doc.description}</p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-400">
                  Read guide
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Quickstart */}
      <section
        id="quickstart"
        className="border-b border-slate-800/80 bg-surface-900/40 py-20 sm:py-24"
      >
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-500/30 bg-brand-500/10 text-brand-400">
              <Terminal className="h-6 w-6" />
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-white">Quickstart</h2>
            <p className="mt-3 text-base text-slate-300">
              Install the precompiled Helix desktop app from GitHub Releases or start the standalone{' '}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 font-mono text-sm">helix-server</code>{' '}
              binary, then open the printed{' '}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300 font-mono text-sm">http://&lt;host&gt;:7878/?pair=&lt;CODE&gt;</code>{' '}
              URL or scan the QR code.
            </p>
          </div>

          <div className="mt-8 overflow-hidden rounded-2xl border border-slate-800 bg-[#0b0f17] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-2.5">
              <span className="text-xs font-mono text-slate-400">bash</span>
              <CopyButton text={QUICKSTART_CODE} />
            </div>
            <pre className="overflow-x-auto p-5 text-sm leading-7 font-mono text-slate-200">
              <code>{QUICKSTART_CODE}</code>
            </pre>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            <a
              href={withBase('docs/getting-started/')}
              onClick={(e) => handleNav(e, '/docs/getting-started/')}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500 transition-colors"
            >
              Getting Started & Installation
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <Github className="h-4 w-4" />
              Download Latest Release
            </a>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="bg-surface-950 py-20 sm:py-24">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-400">FAQ</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="mt-10 space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.question}
                  className="overflow-hidden rounded-xl border border-slate-800/90 bg-surface-900/60"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-white hover:bg-slate-800/40 transition-colors"
                    aria-expanded={isOpen}
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-brand-400' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-slate-800/70 px-5 py-4 text-sm leading-relaxed text-slate-300">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </main>
  );
}
