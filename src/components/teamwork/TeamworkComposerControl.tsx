import { useState } from "react";
import { ChevronDown, ChevronUp, Users } from "lucide-react";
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
  hasExistingRun?: boolean;
  disabled?: boolean;
}

export default function TeamworkComposerControl({
  enabled,
  onToggleEnabled,
  config,
  presets,
  setupOpen = false,
  onToggleSetup,
  hasExistingRun = false,
  disabled = false,
}: TeamworkComposerControlProps) {
  const [showTooltip, setShowTooltip] = useState(false);

  const activePreset = presets.find((p) => p.id === config.presetId) ?? null;

  return (
    <div className="relative inline-flex items-center">
      {!enabled ? (
        <button
          type="button"
          role="switch"
          aria-checked={false}
          aria-label="Enable agent teamwork"
          disabled={disabled}
          onMouseEnter={() => setShowTooltip(true)}
          onMouseLeave={() => setShowTooltip(false)}
          onFocus={() => setShowTooltip(true)}
          onBlur={() => setShowTooltip(false)}
          onClick={() => onToggleEnabled(true)}
          className={cn(
            "inline-flex items-center gap-1 px-2 py-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent transition-colors",
            disabled && "opacity-50 cursor-not-allowed",
          )}
        >
          <Users className="h-3 w-3 shrink-0" />
          <span>Teamwork</span>
          {hasExistingRun && (
            <span className="text-[10px] text-muted-foreground/80">· Off</span>
          )}
        </button>
      ) : (
        <div className="inline-flex items-center rounded-md border border-primary/40 bg-primary/15 text-primary overflow-hidden">
          <button
            type="button"
            role="switch"
            aria-checked={true}
            aria-label="Enable agent teamwork"
            title="Disable agent teamwork"
            disabled={disabled}
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
            onClick={() => onToggleEnabled(false)}
            className={cn(
              "inline-flex items-center gap-1 px-2 py-1 hover:bg-primary/20 transition-colors font-medium",
              disabled && "opacity-50 cursor-not-allowed",
            )}
          >
            <Users className="h-3 w-3 shrink-0" />
            <span>Teamwork</span>
          </button>
          {onToggleSetup && (
            <button
              type="button"
              onClick={onToggleSetup}
              aria-expanded={setupOpen}
              aria-label="Configure team setup"
              className="inline-flex items-center gap-1 px-1.5 py-1 border-l border-primary/30 hover:bg-primary/20 transition-colors text-[11px]"
            >
              <span>
                {activePreset
                  ? activePreset.name
                  : `${config.roles.length} roles`}
              </span>
              {setupOpen ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      )}

      {showTooltip && (
        <div
          role="tooltip"
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 rounded-lg bg-zinc-900 text-zinc-100 px-3 py-2 text-[11px] leading-relaxed shadow-xl border border-zinc-700 z-50 pointer-events-none"
        >
          Coordinate work and progress across agents with a shared task board
          for better results on complex tasks, with correspondingly higher token
          costs.
        </div>
      )}
    </div>
  );
}
