import { useState } from 'react';
import { BookOpen, Github, Menu, PlayCircle, X } from 'lucide-react';
import { withBase } from '../lib/media';
import { REPO_URL } from '../lib/landing';

interface NavbarProps {
  currentPath: string;
  onNavigate?: (path: string) => void;
}

export function Navbar({ currentPath, onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const isDocs = currentPath.startsWith('/docs');

  const handleNav = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (onNavigate && !path.startsWith('http') && !path.includes('#')) {
      e.preventDefault();
      onNavigate(path);
      setMobileOpen(false);
    } else {
      setMobileOpen(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-surface-950/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <a
          href={withBase('')}
          onClick={(e) => handleNav(e, '/')}
          className="flex items-center gap-2.5 text-white font-semibold tracking-tight hover:opacity-90 transition-opacity"
        >
          <img
            src={withBase('favicon.svg')}
            alt="Helix logo"
            className="h-8 w-8 rounded-lg"
            width={32}
            height={32}
          />
          <span className="text-lg">Helix</span>
          <span className="hidden sm:inline-flex items-center rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 text-[11px] font-medium text-brand-400">
            ACP Harness
          </span>
        </a>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
          <a
            href={`${withBase('')}#demos`}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white transition-colors"
          >
            <PlayCircle className="h-4 w-4 text-brand-400" />
            Demos
          </a>
          <a
            href={`${withBase('')}#capabilities`}
            className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white transition-colors"
          >
            Capabilities
          </a>
          <a
            href={withBase('docs/getting-started/')}
            onClick={(e) => handleNav(e, '/docs/getting-started/')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              isDocs
                ? 'bg-brand-500/15 text-brand-400'
                : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            Help Docs
          </a>
          <a
            href={`${withBase('')}#faq`}
            className="rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white transition-colors"
          >
            FAQ
          </a>
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3.5 py-1.5 text-sm font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800 transition-colors"
          >
            <Github className="h-4 w-4" />
            GitHub
          </a>
          <a
            href={withBase('docs/getting-started/')}
            onClick={(e) => handleNav(e, '/docs/getting-started/')}
            className="inline-flex items-center rounded-lg bg-brand-600 px-3.5 py-1.5 text-sm font-medium text-white shadow-sm shadow-brand-600/30 hover:bg-brand-500 transition-colors"
          >
            Get Started
          </a>
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="md:hidden inline-flex items-center justify-center rounded-lg p-2 text-slate-300 hover:bg-slate-800 hover:text-white"
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-800 bg-surface-950 px-4 py-4 space-y-2">
          <a
            href={`${withBase('')}#demos`}
            onClick={() => setMobileOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            Feature Demos
          </a>
          <a
            href={`${withBase('')}#capabilities`}
            onClick={() => setMobileOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            Capabilities
          </a>
          <a
            href={withBase('docs/getting-started/')}
            onClick={(e) => handleNav(e, '/docs/getting-started/')}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            Help Docs
          </a>
          <a
            href={`${withBase('')}#faq`}
            onClick={() => setMobileOpen(false)}
            className="block rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            FAQ
          </a>
          <div className="pt-2 flex flex-col gap-2 border-t border-slate-800">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200"
            >
              <Github className="h-4 w-4" />
              View on GitHub
            </a>
            <a
              href={withBase('docs/getting-started/')}
              onClick={(e) => handleNav(e, '/docs/getting-started/')}
              className="inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white"
            >
              Get Started
            </a>
          </div>
        </div>
      )}
    </header>
  );
}
