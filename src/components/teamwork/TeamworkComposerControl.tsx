import { useState } from "react";
import { ChevronDown, ChevronUp, Info, Settings2, Users } from "lucide-react";
import type { TeamPreset, TeamRoleConfig } from "../../types";
import { cn } from "../../lib/utils";

export function buildDefaultTeamRoles(
  defaultAgentId?: string | null,
): TeamRoleConfig[] {
  return [
    {
      role: "planner",
      label: "Planner",
      agentConnectionId: defaultAgentId ?? null,
      configOptions: {},
      instructions:
        "Decompose the goal into a clear DAG of tasks with dependencies, acceptance criteria, and role assignments.",
    },
    {
      role: "implementer",
      label: "Implementer",
      agentConnectionId: defaultAgentId ?? null,
      configOptions: {},
      instructions:
        "Implement the assigned task cleanly, following existing patterns and adding tests.",
    },
    {
      role: "tester",
      label: "Tester",
      agentConnectionId: defaultAgentId ?? null,
      configOptions: {},
      instructions:
        "Run tests, typechecks, and verification commands. Report needs_rework with concrete details if anything fails.",
    },
    {
      role: "reviewer",
      label: "Reviewer",
      agentConnectionId: defaultAgentId ?? null,
      configOptions: {},
      instructions:
        "Review changes for correctness, edge cases, and adherence to acceptance criteria.",
    },
  ];
}

export interface TeamworkDraftConfig {
  presetId: string | null;
  roles: TeamRoleConfig[];
  maxParallelWorkers: number;
  maxRetries: number;
  autoRunPlan: boolean;
  autoApproveWorkers: boolean;
}

interface TeamworkComposerControlProps {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  config: TeamworkDraftConfig;
  presets: TeamPreset[];
  setupOpen?: boolean;
  onToggleSetup?: () => void;
  disabled?: boolean;
}

export default function TeamworkComposerControl({
  enabled,
  onToggleEnabled,
  config,
  presets,
  setupOpen = false,
  onToggleSetup,
  disabled = false,
}: TeamworkComposerControlProps) {
  const [showTooltip, setShowTooltip] = useState(false);

  const activePreset = presets.find((p) => p.id === config.presetId) ?? null;

  return (
    <div className="relative flex items-center gap-2 text-xs">
      <div className="flex items-center gap-1.5 rounded-full border border-border/80 bg-card/70 px-2.5 py-1">
        <Users
          className={cn(
            "h-3.5 w-3.5",
            enabled ? "text-primary" : "text-muted-foreground",
          )}
        />
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <span className="font-medium text-foreground">
            Enable agent teamwork
          </span>
          <span className="relative inline-flex items-center">
            <button
              type="button"
              aria-label="About agent teamwork"
              onMouseEnter={() => setShowTooltip(true)}
              onMouseLeave={() => setShowTooltip(false)}
              onFocus={() => setShowTooltip(true)}
              onBlur={() => setShowTooltip(false)}
              onClick={(e) => {
                e.preventDefault();
                setShowTooltip((v) => !v);
              }}
              className="text-muted-foreground hover:text-foreground"
            >
              <Info className="h-3.5 w-3.5" />
            </button>
            {showTooltip && (
              <div
                role="tooltip"
                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 rounded-lg bg-zinc-900 text-zinc-100 px-3 py-2 text-[11px] leading-relaxed shadow-xl border border-zinc-700 z-50 pointer-events-none"
              >
                Coordinate work and progress across agents with a shared task
                board for better results on complex tasks, with correspondingly
                higher token costs.
              </div>
            )}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Enable agent teamwork"
            disabled={disabled}
            onClick={() => onToggleEnabled(!enabled)}
            className={cn(
              "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ml-1",
              enabled ? "bg-primary" : "bg-muted-foreground/30",
              disabled && "opacity-50 cursor-not-allowed",
            )}
          >
            <span
              className={cn(
                "inline-block h-3 w-3 transform rounded-full bg-white transition-transform",
                enabled ? "translate-x-3.5" : "translate-x-0.5",
              )}
            />
          </button>
        </label>
      </div>

      {enabled && onToggleSetup && (
        <button
          type="button"
          onClick={onToggleSetup}
          aria-expanded={setupOpen}
          aria-label="Configure team setup"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors font-medium",
            setupOpen
              ? "border-primary/60 bg-primary/15 text-primary"
              : "border-border bg-card/70 text-foreground hover:bg-muted/60",
          )}
        >
          <Settings2 className="h-3 w-3" />
          <span>
            {activePreset
              ? activePreset.name
              : `${config.roles.length} roles configured`}
          </span>
          {setupOpen ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )}
        </button>
      )}
    </div>
  );
}
