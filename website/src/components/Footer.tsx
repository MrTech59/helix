import { Github, BookOpen } from 'lucide-react';
import { DOC_ARTICLES } from '../lib/docs';
import { REPO_URL } from '../lib/landing';
import { withBase } from '../lib/media';

interface FooterProps {
  onNavigate?: (path: string) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http')) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  return (
    <footer className="border-t border-slate-800/80 bg-surface-950">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <img
                src={withBase('favicon.svg')}
                alt="Helix logo"
                className="h-7 w-7 rounded-md"
                width={28}
                height={28}
              />
              <span className="text-base font-semibold text-white">Helix ACP Harness</span>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-slate-400">
              Local-first desktop and headless server harness for orchestrating ACP coding agents,
              multi-model Agent Teamwork, and disconnect-resilient Mobile PWA sessions.
            </p>
            <div className="flex items-center gap-3 pt-1">
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white transition-colors"
              >
                <Github className="h-4 w-4" />
                jodendaal/helix-acp-harness
              </a>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Help Center
            </h3>
            <ul className="space-y-2">
              {DOC_ARTICLES.map((doc) => (
                <li key={doc.slug}>
                  <a
                    href={withBase(`docs/${doc.slug}/`)}
                    onClick={(e) => handleNav(e, `/docs/${doc.slug}/`)}
                    className="text-sm text-slate-300 hover:text-brand-400 transition-colors"
                  >
                    {doc.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
              Resources
            </h3>
            <ul className="space-y-2">
              <li>
                <a
                  href={`${withBase('')}#demos`}
                  className="text-sm text-slate-300 hover:text-brand-400 transition-colors"
                >
                  Feature Demo Videos
                </a>
              </li>
              <li>
                <a
                  href={`${withBase('')}#quickstart`}
                  className="text-sm text-slate-300 hover:text-brand-400 transition-colors"
                >
                  Quickstart CLI
                </a>
              </li>
              <li>
                <a
                  href={withBase('docs/getting-started/')}
                  onClick={(e) => handleNav(e, '/docs/getting-started/')}
                  className="inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-brand-400 transition-colors"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  All Documentation
                </a>
              </li>
              <li>
                <a
                  href={`${REPO_URL}/releases`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-slate-300 hover:text-brand-400 transition-colors"
                >
                  GitHub Releases
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-slate-800/80 pt-6 text-xs text-slate-500">
          <p>Helix — Built with Tauri v2, React 19, TypeScript, Rust, and SQLite.</p>
          <p>Local-first ACP Agent Harness</p>
        </div>
      </div>
    </footer>
  );
}
