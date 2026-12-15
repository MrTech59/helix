import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { PermissionRequestEvent, PermissionScope } from "../types";

interface PermissionRequestCardProps {
  perm: PermissionRequestEvent;
  hasProject: boolean;
  onRespond: (
    requestId: string,
    optionId: string | null,
    scope?: PermissionScope,
  ) => void;
}

export default function PermissionRequestCard({
  perm,
  hasProject,
  onRespond,
}: PermissionRequestCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const allowOpt =
    perm.options.find((o) => o.kind?.toLowerCase().startsWith("allow")) ??
    perm.options.find(
      (o) =>
        o.optionId.toLowerCase().includes("allow") ||
        o.name.toLowerCase().includes("allow"),
    ) ??
    perm.options[0];

  const rejectOpts = perm.options.filter(
    (o) =>
      o.kind?.toLowerCase().startsWith("reject") ||
      o.optionId.toLowerCase().includes("deny") ||
      o.optionId.toLowerCase().includes("reject") ||
      o.name.toLowerCase().includes("deny") ||
      o.name.toLowerCase().includes("reject"),
  );

  const toolLabel = perm.toolName ?? "this tool";

  const chooseAllowScope = (scope: PermissionScope) => {
    if (!allowOpt) return;
    setMenuOpen(false);
    onRespond(perm.requestId, allowOpt.optionId, scope);
  };

  return (
    <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-amber-900 dark:text-amber-100">
            Permission requested{perm.toolName ? ` (${perm.toolName})` : ""}
          </span>
          {perm.workerRole && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-medium">
              {perm.workerRole}
              {perm.taskKey ? ` · ${perm.taskKey}` : ""}
            </span>
          )}
        </div>
        {perm.kind && (
          <span className="text-xs px-2 py-0.5 rounded bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-100 shrink-0">
            {perm.kind}
          </span>
        )}
      </div>

      <p className="text-xs font-mono break-all text-neutral-800 dark:text-neutral-200">
        {perm.title}
      </p>

      {perm.rawInput !== undefined && perm.rawInput !== null && (
        <pre className="text-xs p-2 rounded bg-white/70 dark:bg-neutral-900 overflow-auto max-h-32">
          {JSON.stringify(perm.rawInput, null, 2)}
        </pre>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {allowOpt && (
          <div ref={menuRef} className="relative inline-flex">
            <button
              type="button"
              onClick={() => chooseAllowScope("once")}
              className="px-3 py-1.5 text-xs font-medium rounded-l-md bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Allow once
            </button>
            <button
              type="button"
              aria-label="More allow options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="px-2 py-1.5 rounded-r-md bg-blue-600 text-white hover:bg-blue-700 border-l border-blue-500/60 flex items-center transition-colors cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute bottom-full left-0 mb-1.5 z-30 min-w-[220px] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg py-1"
              >
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  This session
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => chooseAllowScope("session_tool")}
                  className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                >
                  Allow {toolLabel} (session)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => chooseAllowScope("session_all")}
                  className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                >
                  Allow all (session)
                </button>

                {hasProject && (
                  <div className="border-t border-border/60 mt-1 pt-1">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      This project
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => chooseAllowScope("project_tool")}
                      className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                    >
                      Allow {toolLabel} (project)
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => chooseAllowScope("project_all")}
                      className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                    >
                      Allow all (project)
                    </button>
                  </div>
                )}

                <div className="border-t border-border/60 mt-1 pt-1">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Global
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => chooseAllowScope("global_tool")}
                    className="w-full text-left px-2.5 py-1.5 text-xs text-emerald-600 dark:text-emerald-400 hover:bg-accent transition-colors cursor-pointer"
                  >
                    Always allow {toolLabel}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {rejectOpts.map((opt) => (
          <button
            key={opt.optionId}
            type="button"
            onClick={() => onRespond(perm.requestId, opt.optionId, "once")}
            className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600/90 text-white hover:bg-red-600 transition-colors cursor-pointer"
          >
            {opt.name}
          </button>
        ))}

        <button
          type="button"
          onClick={() => onRespond(perm.requestId, null)}
          className="ml-auto px-2.5 py-1.5 text-xs rounded-md text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
