import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronRight,
  Clock,
  List,
  Menu,
  X,
} from 'lucide-react';
import { Lightbox } from '../components/Lightbox';
import { VideoEmbed } from '../components/VideoEmbed';
import { DOC_ARTICLES, getAdjacentDocs, getParsedDoc } from '../lib/docs';
import { withBase } from '../lib/media';

interface DocPageProps {
  slug: string;
  onNavigate?: (path: string) => void;
}

export function DocPage({ slug, onNavigate }: DocPageProps) {
  const doc = getParsedDoc(slug);
  const { prev, next } = getAdjacentDocs(slug);
  const contentRef = useRef<HTMLDivElement>(null);
  const [activeTocId, setActiveTocId] = useState<string>('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{
    src: string;
    alt: string;
    caption?: string;
  } | null>(null);

  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http') && !path.startsWith('#')) {
      e.preventDefault();
      onNavigate(path);
      setMobileSidebarOpen(false);
    } else {
      setMobileSidebarOpen(false);
    }
  };

  // Scrollspy for in-page TOC
  useEffect(() => {
    if (!doc || doc.toc.length === 0) return;
    setActiveTocId(doc.toc[0].id);

    const headingElements = doc.toc
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (headingElements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible?.target.id) {
          setActiveTocId(visible.target.id);
        }
      },
      {
        rootMargin: '-90px 0px -65% 0px',
        threshold: 0,
      }
    );

    headingElements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [doc]);

  // Hydrate copy-code buttons, internal doc links, and screenshot lightbox clicks
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;

    const handleClick = async (e: MouseEvent) => {
      const target = e.target as HTMLElement;

      // Copy code button
      const copyBtn = target.closest<HTMLButtonElement>('[data-copy-code]');
      if (copyBtn) {
        const encoded = copyBtn.getAttribute('data-copy-code') || '';
        const text = decodeURIComponent(encoded);
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        const prevText = copyBtn.textContent;
        copyBtn.textContent = 'Copied!';
        copyBtn.classList.add('text-emerald-300');
        setTimeout(() => {
          copyBtn.textContent = prevText || 'Copy';
          copyBtn.classList.remove('text-emerald-300');
        }, 1600);
        return;
      }

      // Screenshot lightbox
      const img = target.closest<HTMLImageElement>('img[data-lightbox-src]');
      if (img) {
        setLightbox({
          src: img.getAttribute('data-lightbox-src') || img.src,
          alt: img.getAttribute('data-lightbox-alt') || img.alt,
          caption: img.getAttribute('data-lightbox-caption') || undefined,
        });
        return;
      }

      // Internal doc links inside markdown
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (anchor && onNavigate) {
        const href = anchor.getAttribute('href') || '';
        const base = withBase('');
        if (href.startsWith(base) && !href.includes('#')) {
          e.preventDefault();
          const rel = '/' + href.slice(base.length);
          onNavigate(rel);
        }
      }
    };

    container.addEventListener('click', handleClick);
    return () => container.removeEventListener('click', handleClick);
  }, [doc, onNavigate]);

  if (!doc) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-24 text-center">
        <h1 className="text-3xl font-bold text-white">Documentation Page Not Found</h1>
        <p className="mt-3 text-slate-400">
          The requested help article could not be found. Choose a guide below to continue.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <a
            href={withBase('docs/getting-started/')}
            onClick={(e) => handleNav(e, '/docs/getting-started/')}
            className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-500"
          >
            Getting Started
          </a>
          <a
            href={withBase('')}
            onClick={(e) => handleNav(e, '/')}
            className="rounded-xl border border-slate-700 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
          >
            Back to Home
          </a>
        </div>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      {/* Mobile Docs Sidebar Toggle */}
      <div className="mb-6 flex items-center justify-between rounded-xl border border-slate-800 bg-surface-900/70 px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <BookOpen className="h-4 w-4 text-brand-400" />
          <span>{doc.title}</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200"
          aria-expanded={mobileSidebarOpen}
        >
          {mobileSidebarOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          Guides
        </button>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left Sidebar */}
        <aside
          className={`lg:col-span-3 ${
            mobileSidebarOpen ? 'block' : 'hidden'
          } lg:block`}
        >
          <div className="lg:sticky lg:top-24 space-y-6">
            <div>
              <p className="px-3 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                Help Center Guides
              </p>
              <nav className="space-y-1" aria-label="Documentation navigation">
                {DOC_ARTICLES.map((article) => {
                  const isActive = article.slug === doc.slug;
                  return (
                    <a
                      key={article.slug}
                      href={withBase(`docs/${article.slug}/`)}
                      onClick={(e) => handleNav(e, `/docs/${article.slug}/`)}
                      className={`group flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                        isActive
                          ? 'bg-brand-500/15 text-brand-300 font-semibold border border-brand-500/30'
                          : 'text-slate-300 hover:bg-slate-800/60 hover:text-white border border-transparent'
                      }`}
                    >
                      <ChevronRight
                        className={`mt-0.5 h-4 w-4 shrink-0 transition-transform ${
                          isActive
                            ? 'text-brand-400 translate-x-0.5'
                            : 'text-slate-600 group-hover:text-slate-400'
                        }`}
                      />
                      <div>
                        <div>{article.title}</div>
                        <div className="mt-0.5 text-[11px] font-normal text-slate-500">
                          {article.category} · {article.readingTime}
                        </div>
                      </div>
                    </a>
                  );
                })}
              </nav>
            </div>

            <div className="rounded-xl border border-slate-800/80 bg-surface-900/50 p-4">
              <p className="text-xs font-semibold text-white">Need a quick overview?</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Watch all three flagship feature demos on the Helix home page.
              </p>
              <a
                href={`${withBase('')}#demos`}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-400 hover:text-brand-300"
              >
                Watch feature demos
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </aside>

        {/* Main Article Content */}
        <main className="lg:col-span-7 min-w-0">
          {/* Breadcrumb & Header */}
          <div className="mb-8 border-b border-slate-800/80 pb-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mb-3">
              <a
                href={withBase('')}
                onClick={(e) => handleNav(e, '/')}
                className="hover:text-white transition-colors"
              >
                Home
              </a>
              <span>/</span>
              <span>Docs</span>
              <span>/</span>
              <span className="text-brand-400 font-medium">{doc.category}</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {doc.title}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-slate-300">{doc.description}</p>

            <div className="mt-4 flex items-center gap-4 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-brand-400" />
                {doc.readingTime}
              </span>
              <span className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-slate-300">
                {doc.category}
              </span>
            </div>
          </div>

          {/* Rendered Markdown */}
          <article
            ref={contentRef}
            className="doc-prose"
            dangerouslySetInnerHTML={{ __html: doc.html }}
          />

          {/* Embedded Demo Video if present */}
          {doc.demoVideo && (
            <section className="mt-12 border-t border-slate-800/80 pt-8">
              <h2 className="text-xl font-semibold text-white mb-4">
                Demo Video: {doc.demoVideo.title}
              </h2>
              <VideoEmbed
                videoFilename={doc.demoVideo.filename}
                posterFilename={doc.demoVideo.posterFilename}
                caption={doc.demoVideo.caption}
                title={doc.demoVideo.title}
              />
            </section>
          )}

          {/* Previous / Next Navigation */}
          <nav
            className="mt-14 grid grid-cols-1 gap-4 border-t border-slate-800/80 pt-8 sm:grid-cols-2"
            aria-label="Adjacent documentation guides"
          >
            {prev ? (
              <a
                href={withBase(`docs/${prev.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${prev.slug}/`)}
                className="group flex flex-col rounded-xl border border-slate-800 bg-surface-900/50 p-4 hover:border-brand-500/40 hover:bg-surface-900 transition-all"
              >
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </span>
                <span className="mt-1 text-sm font-semibold text-white group-hover:text-brand-300">
                  {prev.title}
                </span>
              </a>
            ) : (
              <div />
            )}

            {next ? (
              <a
                href={withBase(`docs/${next.slug}/`)}
                onClick={(e) => handleNav(e, `/docs/${next.slug}/`)}
                className="group flex flex-col items-end text-right rounded-xl border border-slate-800 bg-surface-900/50 p-4 hover:border-brand-500/40 hover:bg-surface-900 transition-all"
              >
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
                <span className="mt-1 text-sm font-semibold text-white group-hover:text-brand-300">
                  {next.title}
                </span>
              </a>
            ) : (
              <div />
            )}
          </nav>
        </main>

        {/* Right In-Page TOC */}
        <aside className="hidden xl:block xl:col-span-2">
          {doc.toc.length > 0 && (
            <div className="sticky top-24">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                <List className="h-3.5 w-3.5" />
                On this page
              </div>
              <nav className="space-y-1.5 border-l border-slate-800" aria-label="Table of contents">
                {doc.toc.map((item) => {
                  const isActive = activeTocId === item.id;
                  return (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      className={`block border-l-2 -ml-px py-1 text-xs leading-snug transition-colors ${
                        item.level === 3 ? 'pl-5' : 'pl-3'
                      } ${
                        isActive
                          ? 'border-brand-400 text-brand-300 font-medium'
                          : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-600'
                      }`}
                    >
                      {item.text}
                    </a>
                  );
                })}
              </nav>
            </div>
          )}
        </aside>
      </div>

      {lightbox && (
        <Lightbox
          src={lightbox.src}
          alt={lightbox.alt}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
