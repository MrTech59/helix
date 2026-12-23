import { useEffect, useState } from "react";
import {
  CheckCircle2,
  GitBranch,
  HelpCircle,
  Layers,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export const TASK_QUEUE_HELP_DISMISSED_KEY = "helix_task_queue_help_dismissed";

export function useTaskQueueHelpState(defaultExpanded = false) {
  const [open, setOpen] = useState<boolean>(() => {
    if (!defaultExpanded) return false;
    if (typeof window === "undefined") return true;
    try {
      return window.localStorage.getItem(TASK_QUEUE_HELP_DISMISSED_KEY) !== "1";
    } catch {
      return true;
    }
  });

  const dismiss = () => {
    setOpen(false);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(TASK_QUEUE_HELP_DISMISSED_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (!next && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(TASK_QUEUE_HELP_DISMISSED_KEY, "1");
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return { open, setOpen, toggle, dismiss };
}

export interface TaskQueueHelpButtonProps {
  open: boolean;
  onToggle: () => void;
  size?: "xs" | "sm";
}

export function TaskQueueHelpButton({
  open,
  onToggle,
  size = "sm",
}: TaskQueueHelpButtonProps) {
  return (
    <Button
      type="button"
      variant={open ? "secondary" : "outline"}
      size="icon"
      className={cn(size === "xs" ? "h-7 w-7" : "h-8 w-8")}
      onClick={onToggle}
      aria-label="How Task Queue works"
      aria-expanded={open}
      title="How Task Queue works (auto-run, concurrency, worktrees, retries, and review)"
    >
      <HelpCircle className="h-3.5 w-3.5" />
    </Button>
  );
}

export interface TaskQueueHelpBannerProps {
  open: boolean;
  onDismiss: () => void;
  className?: string;
}

const GUIDE_ITEMS = [
  {
    icon: Play,
    title: "Auto-Run & Pause",
    body: "Active projects automatically claim queued tasks when Auto-Run is ON (default). Pausing a project or clicking Pause All non-destructively stops new claims while letting running tasks finish; Run Next / Start Queue claims one task manually.",
  },
  {
    icon: Layers,
    title: "Concurrency & Execution Mode",
    body: "Configure Max Concurrency (1–8) and defaults in Project → Task Queue → Queue Settings. Each task can run as a Single Agent Prompt or Teamwork Mission Preset, locally or on a Remote Worker.",
  },
  {
    icon: GitBranch,
    title: "Isolated Git Worktrees",
    body: "By default each task runs in its own helix/task-* worktree so parallel agents never clobber your working tree.",
  },
  {
    icon: RotateCcw,
    title: "Retries & Restart Recovery",
    body: "Failed or restart-interrupted tasks automatically re-queue up to Max Retries (default 1), and can always be retried or cancelled manually.",
  },
  {
    icon: CheckCircle2,
    title: "Needs Review & Approval",
    body: "Completed tasks move to Needs Review with a worktree diff so you can inspect changes, Create PR, Approve & Merge, or Mark Done.",
  },
] as const;

export function TaskQueueHelpBanner({
  open,
  onDismiss,
  className,
}: TaskQueueHelpBannerProps) {
  if (!open) return null;

  return (
    <section
      aria-label="How Task Queue works"
      data-testid="task-queue-help-banner"
      className={cn(
        "rounded-xl border border-primary/25 bg-primary/[0.04] px-4 py-3 text-xs space-y-2.5",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-3.5 w-3.5 text-primary shrink-0" />
          <h4 className="text-xs font-semibold text-foreground">
            How Task Queue works
          </h4>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss Task Queue guide"
          title="Dismiss guide"
          className="h-6 w-6 rounded-md inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {GUIDE_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-lg border border-border/60 bg-card/70 px-3 py-2 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <Icon className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{item.title}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {item.body}
              </p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
