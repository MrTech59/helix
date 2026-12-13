import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openFileLink } from "../api";
import { isLocalBackend } from "../backend";

interface MarkdownMessageProps {
  content: string;
}

export function fileUrlToPath(href: string): string | null {
  if (!href.startsWith("file://")) return null;
  const withoutFragment = href.split("#")[0];
  let path = withoutFragment.slice("file://".length);
  if (/^\/[A-Za-z]:/.test(path)) {
    path = path.slice(1);
  }
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function allowSafeAndFileUrls(url: string): string {
  const trimmed = url.trim();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("file://")
  ) {
    return trimmed;
  }
  return "";
}

export default function MarkdownMessage({ content }: MarkdownMessageProps) {
  return (
    <div className="space-y-2.5 text-sm leading-relaxed break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={allowSafeAndFileUrls}
        components={{
          h1: ({ children }) => (
            <h1 className="text-lg font-bold mt-3 mb-1.5">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-base font-bold mt-3 mb-1.5">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-sm font-semibold mt-2.5 mb-1">{children}</h3>
          ),
          h4: ({ children }) => (
            <h4 className="text-sm font-medium mt-2 mb-1">{children}</h4>
          ),
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 space-y-1">{children}</ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-neutral-300 dark:border-neutral-600 pl-3 italic text-neutral-600 dark:text-neutral-300">
              {children}
            </blockquote>
          ),
          hr: () => (
            <hr className="border-neutral-200 dark:border-neutral-700 my-3" />
          ),
          a: ({ href, children }) => {
            const filePath = href ? fileUrlToPath(href) : null;
            const isWeb =
              Boolean(href?.startsWith("http://")) ||
              Boolean(href?.startsWith("https://")) ||
              Boolean(href?.startsWith("mailto:"));
            return (
              <a
                href={href || "#"}
                title={filePath ?? href}
                onClick={(e) => {
                  e.preventDefault();
                  if (filePath) {
                    if (isLocalBackend()) {
                      openFileLink(filePath).catch((err) =>
                        console.error("Failed to open file link:", err),
                      );
                    } else if (navigator.clipboard) {
                      navigator.clipboard.writeText(filePath).catch(() => {});
                    }
                  } else if (href && isWeb) {
                    if (isLocalBackend()) {
                      openUrl(href).catch((err) =>
                        console.error("Failed to open URL:", err),
                      );
                    } else {
                      window.open(href, "_blank", "noreferrer");
                    }
                  }
                }}
                className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
              >
                {children}
              </a>
            );
          },
          pre: ({ children }) => (
            <pre className="p-3 rounded-lg bg-neutral-900 text-neutral-100 text-xs font-mono overflow-x-auto my-2">
              {children}
            </pre>
          ),
          code: ({ className, children }) => {
            const isBlock = Boolean(className?.includes("language-"));
            if (isBlock) {
              return <code className={className}>{children}</code>;
            }
            return (
              <code className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-neutral-700/80 font-mono text-xs">
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-2 rounded-lg border border-neutral-200 dark:border-neutral-700">
              <table className="w-full border-collapse text-xs text-left">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-neutral-100 dark:bg-neutral-800/80 text-neutral-700 dark:text-neutral-200">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-700">
              {children}
            </tbody>
          ),
          tr: ({ children }) => (
            <tr className="hover:bg-neutral-100/60 dark:hover:bg-neutral-800/40">
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="px-3 py-2 font-semibold border-b border-neutral-200 dark:border-neutral-700 whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 align-top">{children}</td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
