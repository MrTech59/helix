/**
 * Lazy-loaded KaTeX renderer with in-memory HTML caching.
 *
 * Neither `katex` nor `katex/dist/katex.min.css` is imported statically,
 * keeping the initial app bundle minimal until a message with math renders.
 */

type KatexModule = typeof import("katex");

let katexLoaderPromise: Promise<KatexModule> | null = null;
const MAX_CACHE_ENTRIES = 200;
const renderedMathCache = new Map<string, string>();

function cacheKey(source: string, displayMode: boolean): string {
  return `${displayMode ? "B" : "I"}:${source}`;
}

async function loadKatex(): Promise<KatexModule> {
  if (!katexLoaderPromise) {
    katexLoaderPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ])
      .then(([mod]) => (mod.default ?? mod) as KatexModule)
      .catch((err) => {
        katexLoaderPromise = null;
        throw err;
      });
  }
  return katexLoaderPromise;
}

export function getCachedLatexHtml(
  source: string,
  displayMode: boolean,
): string | null {
  return renderedMathCache.get(cacheKey(source, displayMode)) ?? null;
}

export async function renderLatexToHtml(
  source: string,
  displayMode: boolean,
): Promise<string> {
  const key = cacheKey(source, displayMode);
  const cached = renderedMathCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const katex = await loadKatex();
  const html = katex.renderToString(source, {
    displayMode,
    throwOnError: false,
    strict: "ignore",
    trust: false,
    output: "htmlAndMathml",
  });

  if (renderedMathCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = renderedMathCache.keys().next().value;
    if (oldestKey !== undefined) {
      renderedMathCache.delete(oldestKey);
    }
  }
  renderedMathCache.set(key, html);
  return html;
}

export function clearLatexCacheForTest(): void {
  renderedMathCache.clear();
  katexLoaderPromise = null;
}
