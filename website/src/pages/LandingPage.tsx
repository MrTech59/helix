import { Fragment, useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Cpu,
  Database,
  Download,
  FolderKanban,
  GitBranch,
  Github,
  Globe,
  Monitor,
  Palette,
  Play,
  Plug,
  Search,
  Server,
  Terminal,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { CopyButton } from '../components/CopyButton';
import { VideoEmbed } from '../components/VideoEmbed';
import { DOC_ARTICLES } from '../lib/docs';
import {
  ACP_AGENTS,
  CAPABILITIES,
  FAQS,
  HERO_DATA,
  INSTALL_COMMANDS,
  RELEASES_URL,
  SOLUTION_PILLARS,
  WHY_HELIX_ITEMS,
  type CapabilityIconKey,
  type InstallMode,
  type InstallOs,
  type WhyHelixIconKey,
} from '../lib/landing';
import { withBase } from '../lib/media';

interface LandingPageProps {
  onNavigate?: (path: string) => void;
}

const WHY_HELIX_ICONS: Record<WhyHelixIconKey, LucideIcon> = {
  terminal: Terminal,
  cpu: Cpu,
  'wifi-off': WifiOff,
};

const CAPABILITY_ICONS: Record<CapabilityIconKey, LucideIcon> = {
  'folder-kanban': FolderKanban,
  'git-branch': GitBranch,
  clock: Clock,
  terminal: Terminal,
  'code-2': Code2,
  search: Search,
  database: Database,
  plug: Plug,
  globe: Globe,
  palette: Palette,
  activity: Activity,
  monitor: Monitor,
};

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[12px] text-brand-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [quickstartTab, setQuickstartTab] = useState<InstallMode>('server');
  const [installOs, setInstallOs] = useState<InstallOs>('linux');
  const [serverAutoUpdate, setServerAutoUpdate] = useState(true);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
    if (ua.includes('win')) {
      setInstallOs('windows');
    } else if (ua.includes('mac')) {
      setInstallOs('macos');
    } else {
      setInstallOs('linux');
    }
  }, []);

  const activeInstall = INSTALL_COMMANDS[quickstartTab][installOs];
  const activeCommand =
    quickstartTab === 'server' && !serverAutoUpdate && activeInstall.noAutoUpdateCommand
      ? activeInstall.noAutoUpdateCommand
      : activeInstall.command;

  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http') && !path.startsWith('#')) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <main>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-white/[0.06] bg-surface-950">
        {/* Subtle architectural grid backdrop */}
        <div
          className="bg-grid-pattern pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_75%_60%_at_50%_0%,#000_40%,transparent_100%)]"
          aria-hidden="true"
        />
        {/* Helix cobalt/cyan top radial aura */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_60%_45%_at_50%_-10%,rgba(56,189,248,0.16),rgba(59,130,246,0.08)_45%,transparent_75%)]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-24 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 font-mono text-xs text-zinc-300">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-400" aria-hidden="true" />
              <span>{HERO_DATA.eyebrow}</span>
            </div>

            <h1 className="font-display -mb-2 bg-gradient-to-b from-white via-white to-zinc-400 bg-clip-text pb-2 text-4xl font-bold leading-[1.12] tracking-[-0.035em] text-transparent sm:text-5xl lg:text-[3.75rem]">
              {HERO_DATA.headline}
            </h1>

            <p className="mx-auto mt-5 max-w-2xl text-base leading-[1.65] text-zinc-400 sm:text-lg">
              {HERO_DATA.subheadline}
            </p>

            {/* Primary / Secondary / Tertiary CTAs */}
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <a
                href={withBase(`docs/${HERO_DATA.primaryCta.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${HERO_DATA.primaryCta.slug}/`)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-50 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.4),0_0_24px_rgba(56,189,248,0.14)] transition-all duration-150 hover:bg-white sm:w-auto"
              >
                {HERO_DATA.primaryCta.label}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>

              <a
                href={HERO_DATA.secondaryCta.href}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-zinc-100 transition-all duration-150 hover:border-white/[0.22] hover:bg-white/[0.08] sm:w-auto"
              >
                <Play className="h-3.5 w-3.5 fill-current text-brand-400" aria-hidden="true" />
                {HERO_DATA.secondaryCta.label}
              </a>

              <a
                href={HERO_DATA.tertiaryCta.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
              >
                <Github className="h-4 w-4" aria-hidden="true" />
                {HERO_DATA.tertiaryCta.label}
              </a>
            </div>
          </div>

          {/* Hero Video Showcase with soft cobalt/cyan ambient under-glow */}
          <div className="relative isolate mx-auto mt-10 max-w-5xl sm:mt-12">
            <div
              className="pointer-events-none absolute -inset-x-6 -inset-y-4 -z-10 rounded-3xl bg-gradient-to-r from-brand-500/20 via-brand-400/15 to-brand-500/20 opacity-60 blur-2xl"
              aria-hidden="true"
            />
            <VideoEmbed
              videoFilename={HERO_DATA.videoFilename}
              posterFilename={HERO_DATA.posterFilename}
              caption={HERO_DATA.caption}
              title="helix / launch-promo.mp4"
              muted={false}
            />
          </div>

          {/* Supported ACP Agents Strip */}
          <div className="mx-auto mt-12 max-w-4xl text-center sm:mt-14">
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-zinc-400">
              Works with any ACP agent: 14 built-in presets
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {ACP_AGENTS.map((agent) => (
                <span
                  key={agent}
                  className="rounded-lg border border-white/[0.07] bg-surface-900/80 px-3 py-1.5 text-xs font-medium text-zinc-300"
                >
                  {agent}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Consolidated Why Helix Section */}
      <section className="border-b border-white/[0.06] bg-surface-925 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
              Why Helix
            </p>
            <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
              Stop fighting fragmented agent tooling.
            </h2>
            <p className="mt-3.5 text-base leading-[1.65] text-zinc-400">
              Every AI coding tool ships its own terminal, config format, and ephemeral session
              state. Helix eliminates the tax.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
            {WHY_HELIX_ITEMS.map((item) => {
              const Icon = WHY_HELIX_ICONS[item.icon];
              return (
                <div key={item.title} className="surface-card rounded-xl p-6">
                  <div className="mb-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-300">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-zinc-100">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-[1.65] text-zinc-400">{item.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Solution: Three Core Pillars + Video Demos */}
      <section id="demos" className="border-b border-white/[0.06] bg-surface-950 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
              The Architecture
            </p>
            <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
              Three pillars. One local-first harness.
            </h2>
            <p className="mt-3.5 text-base leading-[1.65] text-zinc-400">
              SQLite-backed, ACP-native, and built for real engineering workflows, from solo edits to
              autonomous teams.
            </p>
          </div>

          <div className="mt-16 space-y-24 lg:mt-20 lg:space-y-32">
            {SOLUTION_PILLARS.map((pillar, idx) => {
              const isReversed = idx % 2 === 1;

              return (
                <div
                  key={pillar.id}
                  className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12"
                >
                  <div className={`lg:col-span-5 ${isReversed ? 'lg:order-2' : ''}`}>
                    <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-brand-400">
                      {pillar.badge}
                    </p>
                    <h3 className="font-display mt-3 text-xl font-semibold tracking-[-0.02em] text-zinc-100 sm:text-2xl">
                      {pillar.title}
                    </h3>
                    <p className="mt-3 text-sm leading-[1.65] text-zinc-400 sm:text-[15px]">
                      {renderInlineCode(pillar.intro)}
                    </p>

                    <ul className="mt-6 space-y-3.5">
                      {pillar.bullets.map((bullet) => (
                        <li key={bullet.label} className="flex items-start gap-3">
                          <span
                            className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-brand-400/30 bg-brand-400/10 text-brand-400"
                            aria-hidden="true"
                          >
                            <Check className="h-2.5 w-2.5" />
                          </span>
                          <div className="text-sm leading-[1.6] text-zinc-400">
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
                        className="group inline-flex items-center gap-1.5 text-sm font-medium text-brand-400 transition-colors duration-150 hover:text-brand-300"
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
              );
            })}
          </div>
        </div>
      </section>

      {/* Capabilities Architectural Bento Grid */}
      <section
        id="capabilities"
        className="border-b border-white/[0.06] bg-surface-925 py-20 sm:py-28"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
              Complete Harness
            </p>
            <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
              Built for deep engineering workflows.
            </h2>
            <p className="mt-3.5 text-base leading-[1.65] text-zinc-400">
              Projects, scheduled automations, headless CLI, interactive PTY terminal, OAuth MCP
              servers, memory, and browser automation, unified out of the box.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.07] sm:grid-cols-2 lg:grid-cols-4">
            {CAPABILITIES.map((row) => {
              const Icon = CAPABILITY_ICONS[row.icon];
              return (
                <div
                  key={row.capability}
                  className="bg-surface-950 p-6 transition-colors duration-150 hover:bg-surface-900/90"
                >
                  <div className="mb-4 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-brand-400">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-zinc-100">
                    {row.capability}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-[13px]">
                    {row.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Help Center Guides (Balanced 6-Column Bento) */}
      <section className="border-b border-white/[0.06] bg-surface-950 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
                Help Center
              </p>
              <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
                In-depth configuration guides.
              </h2>
              <p className="mt-3 text-base leading-[1.65] text-zinc-400">
                Step-by-step walkthroughs with real screenshots, CLI flags, and embedded demos.
              </p>
            </div>
            <a
              href={withBase('docs/getting-started/')}
              onClick={(e) => handleNav(e, '/docs/getting-started/')}
              className="group inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-zinc-400 transition-colors duration-150 hover:text-zinc-100"
            >
              <BookOpen className="h-4 w-4 text-brand-400" aria-hidden="true" />
              Browse all docs
              <ArrowRight
                className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </a>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
            {DOC_ARTICLES.map((doc, idx) => (
              <a
                key={doc.slug}
                href={withBase(`docs/${doc.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${doc.slug}/`)}
                className={`surface-card group flex flex-col justify-between rounded-xl p-6 transition-all duration-150 hover:border-white/[0.18] ${
                  idx < 2 ? 'lg:col-span-3' : 'lg:col-span-2'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 font-mono text-[11px] text-brand-300">
                      {doc.category}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {doc.readingTime}
                    </span>
                  </div>
                  <h3 className="mt-4 text-[16px] font-semibold tracking-[-0.01em] text-zinc-100 transition-colors duration-150 group-hover:text-white">
                    {doc.title}
                  </h3>
                  <p className="mt-2 text-sm leading-[1.6] text-zinc-400">{doc.description}</p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-brand-400 transition-colors duration-150 group-hover:text-brand-300">
                  Read guide
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Quickstart Section with Interactive Segmented Tabs */}
      <section
        id="quickstart"
        className="border-b border-white/[0.06] bg-surface-925 py-20 sm:py-28"
      >
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
              Quickstart
            </p>
            <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
              Up and running in under a minute.
            </h2>
            <p className="mt-3 text-base leading-[1.65] text-zinc-400">
              Launch the standalone headless server or install the native desktop app from GitHub
              Releases.
            </p>
          </div>

          {/* Mode + OS Picker */}
          <div className="mt-8 flex flex-col items-center gap-3">
            <div
              role="tablist"
              aria-label="Quickstart installation target"
              className="grid w-full max-w-sm grid-cols-2 rounded-xl border border-white/[0.08] bg-surface-950 p-1"
            >
              <button
                type="button"
                role="tab"
                id="tab-server"
                aria-selected={quickstartTab === 'server'}
                aria-controls="panel-quickstart"
                onClick={() => setQuickstartTab('server')}
                className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-all duration-150 ${
                  quickstartTab === 'server'
                    ? 'bg-white/[0.08] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Server className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
                Headless Server
              </button>
              <button
                type="button"
                role="tab"
                id="tab-desktop"
                aria-selected={quickstartTab === 'desktop'}
                aria-controls="panel-quickstart"
                onClick={() => setQuickstartTab('desktop')}
                className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-all duration-150 ${
                  quickstartTab === 'desktop'
                    ? 'bg-white/[0.08] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Download className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
                Desktop App
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <div
                role="radiogroup"
                aria-label="Choose operating system"
                className="inline-flex items-center rounded-lg border border-white/[0.08] bg-surface-950 p-0.5"
              >
                {(
                  [
                    { id: 'macos', label: 'macOS' },
                    { id: 'linux', label: 'Linux' },
                    { id: 'windows', label: 'Windows' },
                  ] as const
                ).map((osOption) => (
                  <button
                    key={osOption.id}
                    type="button"
                    role="radio"
                    aria-checked={installOs === osOption.id}
                    onClick={() => setInstallOs(osOption.id)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-all duration-150 ${
                      installOs === osOption.id
                        ? 'bg-brand-500/20 text-brand-300 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {osOption.label}
                  </button>
                ))}
              </div>

              {quickstartTab === 'server' && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.08] bg-surface-950 px-3 py-1.5 text-xs text-zinc-300 hover:border-white/[0.15]">
                  <input
                    type="checkbox"
                    checked={serverAutoUpdate}
                    onChange={(e) => setServerAutoUpdate(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-400"
                  />
                  <span>Auto-update when idle</span>
                </label>
              )}
            </div>
          </div>

          {/* Copyable One-Liner Terminal Panel */}
          <div className="mt-5">
            <div
              id="panel-quickstart"
              role="tabpanel"
              aria-labelledby={quickstartTab === 'server' ? 'tab-server' : 'tab-desktop'}
              className="overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0c10] shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.025] px-4 py-2.5">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/[0.12]" />
                  </div>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {activeInstall.shellLabel}
                  </span>
                </div>
                <CopyButton text={activeCommand} />
              </div>
              <pre className="overflow-x-auto p-5 font-mono text-sm leading-7 text-zinc-200">
                <code>
                  <span className="select-none text-zinc-600">{activeInstall.prompt}</span>
                  {activeCommand}
                </code>
              </pre>
              <div className="border-t border-white/[0.07] bg-surface-925/80 px-5 py-3 text-xs leading-relaxed text-zinc-400">
                {renderInlineCode(activeInstall.note)}
              </div>
            </div>

            {quickstartTab === 'server' && (
              <div className="surface-card mt-4 rounded-2xl p-5">
                <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-brand-400">
                  Next Steps: Pair Your Browser, Phone, or Desktop App
                </p>
                <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <div className="font-mono text-[11px] text-brand-400">01 · Get Pairing Code</div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                      The installer prints your{' '}
                      <strong className="text-zinc-100">Pairing URL, code, and QR</strong>{' '}
                      automatically. Need a fresh code later? Run{' '}
                      {renderInlineCode('`helix-server pair`')}.
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <div className="font-mono text-[11px] text-brand-400">02 · Connect Device</div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                      <strong className="text-zinc-100">Browser / Phone:</strong> open the printed
                      Pairing URL or scan the QR.{' '}
                      <strong className="text-zinc-100">Desktop:</strong> open{' '}
                      <em>Backends &amp; Paired Devices → Pair a remote Helix server</em>.
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                    <div className="font-mono text-[11px] text-brand-400">03 · Always Up to Date</div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                      Restarts automatically on reboot and updates when idle. Manage anytime via{' '}
                      {renderInlineCode('`helix-server service status`')} or{' '}
                      <strong className="text-zinc-100">Settings → About</strong>.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-50 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.4),0_0_24px_rgba(56,189,248,0.14)] transition-all duration-150 hover:bg-white sm:w-auto"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download Latest Release
            </a>
            <a
              href={withBase('docs/getting-started/')}
              onClick={(e) => handleNav(e, '/docs/getting-started/')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-zinc-100 transition-all duration-150 hover:border-white/[0.22] hover:bg-white/[0.08] sm:w-auto"
            >
              Getting Started Guide
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="bg-surface-950 py-20 sm:py-28">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-brand-400">
              FAQ
            </p>
            <h2 className="font-display mt-3 text-2xl font-bold leading-[1.15] tracking-[-0.025em] text-zinc-50 sm:text-3xl lg:text-[2.25rem]">
              Frequently asked questions.
            </h2>
          </div>

          <div className="mt-10 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.08] bg-surface-900/60">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              const panelId = `faq-panel-${idx}`;
              const buttonId = `faq-button-${idx}`;

              return (
                <div
                  key={item.question}
                  className={`transition-colors duration-150 ${isOpen ? 'bg-white/[0.02]' : ''}`}
                >
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[15px] font-medium text-zinc-100 transition-colors duration-150 hover:text-white sm:px-6"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-brand-400' : 'text-zinc-500'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                      isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="px-5 pb-5 pt-0.5 text-sm leading-[1.7] text-zinc-400 sm:px-6">
                        <p>{renderInlineCode(item.answer)}</p>
                        {item.docSlug && (
                          <div className="mt-3">
                            <a
                              href={withBase(`docs/${item.docSlug}/`)}
                              onClick={(e) => handleNav(e, `/docs/${item.docSlug}/`)}
                              className="group inline-flex items-center gap-1.5 text-xs font-medium text-brand-400 transition-colors duration-150 hover:text-brand-300"
                            >
                              Read the {item.docLabel ?? 'documentation guide'}
                              <ArrowRight
                                className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                                aria-hidden="true"
                              />
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </main>
  );
}
