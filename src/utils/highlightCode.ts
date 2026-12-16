import { getActiveShikiTheme } from "../themes";

const SHIKI_LANG_MAP: Record<string, string> = {
  typescript: "typescript",
  tsx: "tsx",
  javascript: "javascript",
  jsx: "jsx",
  rust: "rust",
  python: "python",
  markdown: "markdown",
  json: "json",
  css: "css",
  html: "html",
  toml: "toml",
  yaml: "yaml",
  sql: "sql",
  shell: "bash",
  powershell: "powershell",
  gdscript: "python",
};

const MAX_CACHE_ENTRIES = 30;
const highlightCache = new Map<string, string>();

export function mapHelixLanguageToShiki(language: string): string | null {
  return SHIKI_LANG_MAP[language.toLowerCase()] ?? null;
}

export async function highlightCodeToHtml(
  code: string,
  language: string,
  theme: string = getActiveShikiTheme(),
): Promise<string | null> {
  const shikiLang = mapHelixLanguageToShiki(language);
  if (!shikiLang || !code || code.length > 200_000) {
    return null;
  }

  const cacheKey = `${theme}:${shikiLang}:${code}`;
  const cached = highlightCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  try {
    const { codeToHtml } = await import("shiki/bundle/web");
    const html = await codeToHtml(code, {
      lang: shikiLang,
      theme,
    });
    const transparentHtml = html.replace(
      /background-color:\s*#[0-9a-fA-F]+;?/g,
      "background-color: transparent;",
    );
    if (highlightCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = highlightCache.keys().next().value;
      if (oldestKey !== undefined) {
        highlightCache.delete(oldestKey);
      }
    }
    highlightCache.set(cacheKey, transparentHtml);
    return transparentHtml;
  } catch {
    return null;
  }
}

export async function highlightCodeToLines(
  code: string,
  language: string,
  theme: string = getActiveShikiTheme(),
): Promise<string[] | null> {
  const html = await highlightCodeToHtml(code, language, theme);
  if (!html) return null;

  const lineCount = code.split(/\r?\n/).length;
  const matches = Array.from(
    html.matchAll(/<span class="line">([\s\S]*?)<\/span>(?=\n|<\/code>)/g),
  );
  if (matches.length !== lineCount) {
    return null;
  }
  return matches.map((m) => m[1]);
}
