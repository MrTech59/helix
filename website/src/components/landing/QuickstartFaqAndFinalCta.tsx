import { Fragment, useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Download,
  ExternalLink,
  Github,
  Server,
} from 'lucide-react';
import { CopyButton } from '../CopyButton';
import { DownloadButton } from '../DownloadButton';
import {
  createFallbackReleaseDownloads,
  fetchLatestReleaseDownloads,
  getOptionsForOsFamily,
  type ResolvedReleaseDownloads,
} from '../../lib/downloads';
import {
  FAQS,
  INSTALL_COMMANDS,
  REPO_URL,
  type InstallMode,
  type InstallOs,
} from '../../lib/landing';
import { withBase } from '../../lib/media';
import { InteractiveAgentPile } from './InteractiveAgentPile';
import { ScrollReveal } from './ScrollReveal';

interface QuickstartFaqAndFinalCtaProps {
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

export function QuickstartFaqAndFinalCta({ onNavigate }: QuickstartFaqAndFinalCtaProps) {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [quickstartTab, setQuickstartTab] = useState<InstallMode>('server');
  const [installOs, setInstallOs] = useState<InstallOs>('linux');
  const [serverAutoUpdate, setServerAutoUpdate] = useState(true);
  const [release, setRelease] = useState<ResolvedReleaseDownloads>(() =>
    createFallbackReleaseDownloads()
  );

  useEffect(() => {
    let active = true;
    fetchLatestReleaseDownloads().then((resolved) => {
      if (active) setRelease(resolved);
    });

    if (typeof navigator === 'undefined') return () => { active = false; };
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
    if (ua.includes('win')) {
      setInstallOs('windows');
    } else if (ua.includes('mac')) {
      setInstallOs('macos');
    } else {
      setInstallOs('linux');
    }

    return () => {
      active = false;
    };
  }, []);

  const desktopDirectOptions = getOptionsForOsFamily(installOs);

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
    <>
      {/* ================================================================ */}
      {/* QUICKSTART INSTALLER SECTION                                     */}
      {/* ================================================================ */}
      <section
        id="quickstart"
        className="border-b border-white/[0.06] bg-[#070a13] py-24 sm:py-32"
      >
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal>
            <div className="text-center">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                Quickstart
              </p>
              <h2 className="font-display mt-3 text-3xl font-extrabold leading-[1.08] tracking-[-0.03em] text-white sm:text-5xl">
                Up and running in under a minute.
              </h2>
              <p className="mt-3.5 text-sm leading-relaxed text-zinc-400 sm:text-base">
                Launch the standalone headless server or install the native desktop app from GitHub
                Releases.
              </p>
            </div>
          </ScrollReveal>

          {/* Mode + OS Picker */}
          <ScrollReveal delayMs={60}>
            <div className="mt-8 flex flex-col items-center gap-3">
              <div
                role="tablist"
                aria-label="Quickstart installation target"
                className="grid w-full max-w-sm grid-cols-2 rounded-xl border border-white/[0.09] bg-[#050811] p-1"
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
                      ? 'bg-white/[0.09] text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Server className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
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
                      ? 'bg-white/[0.09] text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Download className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                  Desktop App
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <div
                  role="radiogroup"
                  aria-label="Choose operating system"
                  className="inline-flex items-center rounded-lg border border-white/[0.09] bg-[#050811] p-0.5"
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
                          ? 'bg-cyan-500/20 text-cyan-200 shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {osOption.label}
                    </button>
                  ))}
                </div>

                {quickstartTab === 'server' && (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.09] bg-[#050811] px-3 py-1.5 text-xs text-zinc-300 hover:border-white/[0.16]">
                    <input
                      type="checkbox"
                      checked={serverAutoUpdate}
                      onChange={(e) => setServerAutoUpdate(e.target.checked)}
                      className="h-3.5 w-3.5 accent-cyan-400"
                    />
                    <span>Auto-update when idle</span>
                  </label>
                )}
              </div>
            </div>

            {/* Direct Installer Option (Desktop App) + Copyable One-Liner Terminal Panel */}
            <div className="mt-5">
              {quickstartTab === 'desktop' && (
                <div className="surface-card mb-4 rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-cyan-400">
                        Direct Installer {release.version ? `· ${release.version}` : ''}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        Click to download the native installer directly, or use the terminal one-liner below.
                      </p>
                    </div>
                    <a
                      href={release.releaseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-cyan-300"
                    >
                      <span>All release assets</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {desktopDirectOptions.map((option, idx) => {
                      const href = release.urls[option.id];
                      const isDirect = release.directFlags[option.id];
                      const isPrimary = idx === 0;
                      return (
                        <a
                          key={option.id}
                          href={href}
                          target={isDirect ? undefined : '_blank'}
                          rel={isDirect ? undefined : 'noopener noreferrer'}
                          className={
                            isPrimary
                              ? 'inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-white to-zinc-200 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.45),0_0_24px_rgba(0,217,255,0.2)] transition-all duration-150 hover:scale-[1.01] hover:from-white hover:to-white sm:text-sm'
                              : 'inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-zinc-100 transition-all duration-150 hover:border-cyan-400/40 hover:bg-white/[0.08] sm:text-sm'
                          }
                        >
                          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{option.menuTitle}</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                              isPrimary
                                ? 'bg-zinc-950/10 text-zinc-700'
                                : 'bg-white/[0.06] text-zinc-400'
                            }`}
                          >
                            {option.formatBadge}
                          </span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}

              <div
                id="panel-quickstart"
                role="tabpanel"
                aria-labelledby={quickstartTab === 'server' ? 'tab-server' : 'tab-desktop'}
                className="overflow-hidden rounded-2xl border border-cyan-400/20 bg-[#050811] shadow-[0_24px_70px_-20px_rgba(0,0,0,0.85),0_0_40px_rgba(0,217,255,0.08)]"
              >
                <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.025] px-4 py-2.5">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-400/50" />
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400/50" />
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/50" />
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {activeInstall.shellLabel}
                    </span>
                  </div>
                  <CopyButton text={activeCommand} />
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-sm leading-7 text-zinc-100">
                  <code>
                    <span className="select-none text-cyan-500/70">{activeInstall.prompt}</span>
                    {activeCommand}
                  </code>
                </pre>
                <div className="border-t border-white/[0.07] bg-[#0a0f1c]/85 px-5 py-3 text-xs leading-relaxed text-zinc-400">
                  {renderInlineCode(activeInstall.note)}
                </div>
              </div>

              {quickstartTab === 'server' && (
                <div className="surface-card mt-4 rounded-2xl p-5">
                  <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-cyan-400">
                    Next Steps: Pair Your Browser, Phone, or Desktop App
                  </p>
                  <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                      <div className="font-mono text-[11px] text-cyan-400">
                        01 · Get Pairing Code
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                        The installer prints your{' '}
                        <strong className="text-zinc-100">Pairing URL, code, and QR</strong>{' '}
                        automatically. Need a fresh code later? Run{' '}
                        {renderInlineCode('`helix-server pair`')}.
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                      <div className="font-mono text-[11px] text-cyan-400">02 · Connect Device</div>
                      <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                        <strong className="text-zinc-100">Browser / Phone:</strong> open the printed
                        Pairing URL or scan the QR.{' '}
                        <strong className="text-zinc-100">Desktop:</strong> open{' '}
                        <em>Backends &amp; Paired Devices → Pair a remote Helix server</em>.
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
                      <div className="font-mono text-[11px] text-cyan-400">
                        03 · Always Up to Date
                      </div>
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
          </ScrollReveal>
        </div>
      </section>

      {/* ================================================================ */}
      {/* FAQ ACCORDION                                                    */}
      {/* ================================================================ */}
      <section id="faq" className="border-b border-white/[0.06] bg-[#050811] py-20 sm:py-28">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal>
            <div className="text-center">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                FAQ
              </p>
              <h2 className="font-display mt-3 text-3xl font-extrabold leading-[1.1] tracking-[-0.03em] text-white sm:text-4xl">
                Frequently asked questions.
              </h2>
            </div>

            <div className="mt-10 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0a0f1c]/70">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                const panelId = `faq-panel-${idx}`;
                const buttonId = `faq-button-${idx}`;

                return (
                  <div
                    key={item.question}
                    className={`transition-colors duration-150 ${isOpen ? 'bg-white/[0.025]' : ''}`}
                  >
                    <button
                      id={buttonId}
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[15px] font-medium text-zinc-100 transition-colors hover:text-white sm:px-6"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-cyan-400' : 'text-zinc-500'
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
                                className="group inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 transition-colors hover:text-cyan-300"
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
          </ScrollReveal>
        </div>
      </section>

      {/* ================================================================ */}
      {/* FINAL KINETIC CTA WITH GATHERED ACP AGENT TILES                  */}
      {/* ================================================================ */}
      <section className="relative overflow-hidden bg-[#060913] pt-24 pb-52 sm:pt-32 sm:pb-44 lg:pb-36">
        <div
          className="bg-grid-pattern pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_70%_70%_at_50%_60%,#000_25%,transparent_100%)]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-[radial-gradient(ellipse_60%_60%_at_50%_100%,rgba(0,217,255,0.18),rgba(139,92,246,0.08)_45%,transparent_80%)]"
          aria-hidden="true"
        />

        <div className="relative z-20 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <ScrollReveal>
            <div className="max-w-3xl">
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-cyan-400">
                Open Source · Local-First · Rust + Tauri v2
              </p>
              <h2 className="font-display mt-4 text-4xl font-extrabold leading-[1.02] tracking-[-0.045em] text-white sm:text-6xl lg:text-[4.5rem]">
                <span className="block">Your agents deserve</span>
                <span className="mt-1 -mb-[0.16em] block bg-gradient-to-r from-cyan-300 via-white to-violet-300 bg-clip-text pb-[0.16em] leading-[1.12] text-transparent sm:pl-10">
                  one unified harness.
                </span>
              </h2>

              <div className="mt-9">
                <DownloadButton
                  align="left"
                  size="lg"
                  showScriptsLink={false}
                  secondaryActions={
                    <>
                      <a
                        href={withBase('docs/getting-started/')}
                        onClick={(e) => handleNav(e, '/docs/getting-started/')}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.14] bg-white/[0.04] px-5 py-3 text-sm font-medium text-zinc-100 transition-colors hover:border-cyan-400/40 hover:bg-white/[0.08]"
                      >
                        Getting Started Guide
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </a>
                      <a
                        href={REPO_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-transparent px-4 py-3 text-sm font-medium text-zinc-400 transition-colors hover:border-white/[0.2] hover:text-white"
                      >
                        <Github className="h-4 w-4" aria-hidden="true" />
                        Star on GitHub
                      </a>
                    </>
                  }
                />
              </div>
            </div>
          </ScrollReveal>
        </div>

        {/* Interactive Physics-Driven ACP Agent Tile Pile */}
        <InteractiveAgentPile />
      </section>
    </>
  );
}
