import { useEffect, useState } from "react";
import { CircleDot, GitPullRequest } from "lucide-react";
import type { SessionSourceControlLink } from "../../types";
import { listSessionSourceControlLinks } from "../../api";

interface SessionSourceControlChipsProps {
  sessionId: string;
}

export const SESSION_SC_LINKS_CHANGED_EVENT = "helix:sc-links-changed";

export function notifySessionSourceControlLinksChanged(sessionId: string) {
  window.dispatchEvent(
    new CustomEvent(SESSION_SC_LINKS_CHANGED_EVENT, { detail: { sessionId } }),
  );
}

export default function SessionSourceControlChips({
  sessionId,
}: SessionSourceControlChipsProps) {
  const [links, setLinks] = useState<SessionSourceControlLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      listSessionSourceControlLinks(sessionId)
        .then((rows) => {
          if (!cancelled) setLinks(rows);
        })
        .catch(() => {
          if (!cancelled) setLinks([]);
        });
    };
    load();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!detail?.sessionId || detail.sessionId === sessionId) {
        load();
      }
    };
    window.addEventListener(SESSION_SC_LINKS_CHANGED_EVENT, onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(SESSION_SC_LINKS_CHANGED_EVENT, onChanged);
    };
  }, [sessionId]);

  if (links.length === 0) return null;

  return (
    <>
      {links.slice(0, 3).map((link) => {
        const isPr = link.linkType === "pull_request";
        const prefix =
          !isPr && link.provider === "azure_devops" ? "AB#" : isPr ? "PR #" : "#";
        return (
          <a
            key={link.id}
            href={link.url || undefined}
            target="_blank"
            rel="noreferrer"
            title={`${link.title || link.itemKey} (${link.state || "open"})`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-[11px] font-mono max-w-[130px] truncate hover:bg-primary/20 transition-colors"
          >
            {isPr ? (
              <GitPullRequest className="h-3 w-3 shrink-0" />
            ) : (
              <CircleDot className="h-3 w-3 shrink-0" />
            )}
            <span className="truncate">
              {prefix}
              {link.itemKey}
            </span>
          </a>
        );
      })}
    </>
  );
}
