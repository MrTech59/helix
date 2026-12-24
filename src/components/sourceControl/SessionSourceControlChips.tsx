import { useEffect, useState } from "react";
import {
  CircleDot,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquareText,
  Wrench,
} from "lucide-react";
import type { SessionSourceControlLink } from "../../types";
import { listSessionSourceControlLinks } from "../../api";
import { cn } from "../../lib/utils";

interface SessionSourceControlChipsProps {
  sessionId: string;
  onOpenPullRequest?: (link: SessionSourceControlLink) => void;
  onOpenIssue?: (link: SessionSourceControlLink) => void;
  onFixFailingChecks?: (prNumber: number) => void;
  onAddressPrReviewComments?: (prNumber: number) => void;
}

export const SESSION_SC_LINKS_CHANGED_EVENT = "helix:sc-links-changed";

export function notifySessionSourceControlLinksChanged(sessionId: string) {
  window.dispatchEvent(
    new CustomEvent(SESSION_SC_LINKS_CHANGED_EVENT, { detail: { sessionId } }),
  );
}

function chipToneClass(link: SessionSourceControlLink): string {
  const state = (link.state || "open").toLowerCase();
  if (state === "merged") {
    return "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-400 hover:bg-violet-500/20";
  }
  if (state === "closed") {
    return "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-400 hover:bg-rose-500/20";
  }
  if (state === "draft") {
    return "border-border bg-muted/70 text-muted-foreground hover:bg-muted";
  }
  if (link.linkType === "pull_request") {
    return "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20";
  }
  return "border-primary/30 bg-primary/10 text-primary hover:bg-primary/20";
}

function LinkIcon({ link }: { link: SessionSourceControlLink }) {
  if (link.linkType !== "pull_request") {
    return <CircleDot className="h-3 w-3 shrink-0" />;
  }
  const state = (link.state || "open").toLowerCase();
  if (state === "merged") return <GitMerge className="h-3 w-3 shrink-0" />;
  if (state === "closed") return <GitPullRequestClosed className="h-3 w-3 shrink-0" />;
  if (state === "draft") return <GitPullRequestDraft className="h-3 w-3 shrink-0" />;
  return <GitPullRequest className="h-3 w-3 shrink-0" />;
}

export default function SessionSourceControlChips({
  sessionId,
  onOpenPullRequest,
  onOpenIssue,
  onFixFailingChecks,
  onAddressPrReviewComments,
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
        const tooltip = `${link.title || link.itemKey} (${link.state || "open"})`;
        const tone = chipToneClass(link);

        const prNum = isPr ? Number.parseInt(link.itemKey, 10) : Number.NaN;
        const canRunPrActions =
          isPr &&
          Number.isFinite(prNum) &&
          (link.state || "open").toLowerCase() !== "merged" &&
          (link.state || "open").toLowerCase() !== "closed";

        if (isPr && onOpenPullRequest) {
          return (
            <span
              key={link.id}
              className={cn(
                "inline-flex items-center rounded-md border text-[11px] font-mono max-w-[230px] transition-colors overflow-hidden",
                tone,
              )}
            >
              <button
                type="button"
                onClick={() => onOpenPullRequest(link)}
                title={`${tooltip} — Open in Helix PR tab`}
                className="inline-flex items-center gap-1 px-2 py-0.5 truncate focus:outline-none"
              >
                <LinkIcon link={link} />
                <span className="truncate">
                  {prefix}
                  {link.itemKey}
                </span>
              </button>
              {canRunPrActions && onFixFailingChecks && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onFixFailingChecks(prNum);
                  }}
                  aria-label={`Fix failing checks for PR #${link.itemKey}`}
                  title="Fix Failing Checks — load CI failure logs into composer"
                  className="px-1 py-0.5 border-l border-current/20 opacity-75 hover:opacity-100 hover:bg-rose-500/15 transition-all shrink-0"
                >
                  <Wrench className="h-2.5 w-2.5" />
                </button>
              )}
              {canRunPrActions && onAddressPrReviewComments && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddressPrReviewComments(prNum);
                  }}
                  aria-label={`Address PR review comments for PR #${link.itemKey}`}
                  title="Address PR Review Comments — load unresolved threads into composer"
                  className="px-1 py-0.5 border-l border-current/20 opacity-75 hover:opacity-100 hover:bg-amber-500/15 transition-all shrink-0"
                >
                  <MessageSquareText className="h-2.5 w-2.5" />
                </button>
              )}
              {link.url && (
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Open ${prefix}${link.itemKey} in browser`}
                  title="Open in browser"
                  className="px-1 py-0.5 border-l border-current/20 opacity-70 hover:opacity-100 transition-opacity shrink-0"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </span>
          );
        }

        if (!isPr && onOpenIssue) {
          return (
            <span
              key={link.id}
              className={cn(
                "inline-flex items-center rounded-md border text-[11px] font-mono max-w-[180px] transition-colors overflow-hidden",
                tone,
              )}
            >
              <button
                type="button"
                onClick={() => onOpenIssue(link)}
                title={`${tooltip} — Open in Helix Issue tab`}
                className="inline-flex items-center gap-1 px-2 py-0.5 truncate focus:outline-none"
              >
                <LinkIcon link={link} />
                <span className="truncate">
                  {prefix}
                  {link.itemKey}
                </span>
              </button>
              {link.url && (
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Open ${prefix}${link.itemKey} in browser`}
                  title="Open in browser"
                  className="px-1 py-0.5 border-l border-current/20 opacity-70 hover:opacity-100 transition-opacity shrink-0"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </span>
          );
        }

        return (
          <a
            key={link.id}
            href={link.url || undefined}
            target="_blank"
            rel="noreferrer"
            title={tooltip}
            className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono max-w-[130px] truncate transition-colors",
              tone,
            )}
          >
            <LinkIcon link={link} />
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
