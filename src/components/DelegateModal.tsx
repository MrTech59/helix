import { useState } from "react";
import { GitFork, X } from "lucide-react";
import type { AgentConnection } from "../types";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Button } from "./ui/button";

interface DelegateModalProps {
  agents: AgentConnection[];
  defaultAgentId?: string | null;
  hasProject: boolean;
  onDelegate: (opts: {
    agentConnectionId: string;
    prompt: string;
    useWorktree: boolean;
  }) => Promise<void>;
  onClose: () => void;
}

export default function DelegateModal({
  agents,
  defaultAgentId,
  hasProject,
  onDelegate,
  onClose,
}: DelegateModalProps) {
  const initialAgent =
    defaultAgentId ?? agents.find((a) => a.is_default)?.id ?? agents[0]?.id ?? "";
  const [agentConnectionId, setAgentConnectionId] = useState(initialAgent);
  const [prompt, setPrompt] = useState("");
  const [useWorktree, setUseWorktree] = useState(hasProject);
  const [isLaunching, setIsLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentConnectionId || !prompt.trim() || isLaunching) return;
    setIsLaunching(true);
    setError(null);
    try {
      await onDelegate({
        agentConnectionId,
        prompt: prompt.trim(),
        useWorktree: hasProject && useWorktree,
      });
      onClose();
    } catch (err) {
      setError(String(err));
      setIsLaunching(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Delegate task to agent"
    >
      <div className="w-full max-w-lg max-h-[92dvh] rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/60 shrink-0">
          <div className="flex items-center gap-2">
            <GitFork className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Delegate to Agent</h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close delegate modal"
            onClick={onClose}
            className="h-9 w-9 sm:h-7 sm:w-7"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-md border border-destructive/40 bg-destructive/15 text-destructive">
              {error}
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="delegate-agent-select"
              className="block font-medium text-foreground"
            >
              Target ACP Agent
            </label>
            <SearchableConfigSelect
              id="delegate-agent-select"
              ariaLabel="Target ACP Agent"
              optionName="Target ACP Agent"
              choices={agents.map((a) => ({
                value: a.id,
                name: `${a.name} (${a.transport})`,
              }))}
              value={agentConnectionId}
              variant="compact"
              triggerClassName="h-8 px-2.5 rounded-md text-xs"
              onChange={setAgentConnectionId}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="delegate-prompt"
              className="block font-medium text-foreground"
            >
              Task Prompt
            </label>
            <textarea
              id="delegate-prompt"
              aria-label="Task Prompt"
              rows={4}
              placeholder="Describe the sub-task for this agent..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full p-2.5 rounded-md border border-input bg-background text-xs resize-none focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          {hasProject && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useWorktree}
                onChange={(e) => setUseWorktree(e.target.checked)}
                className="rounded border-border"
              />
              <span>Isolate in a new Git worktree branch</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isLaunching}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!agentConnectionId || !prompt.trim() || isLaunching}
            >
              {isLaunching ? "Launching…" : "Launch delegated session"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
