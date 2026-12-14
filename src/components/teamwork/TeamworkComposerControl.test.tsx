import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import TeamworkComposerControl, {
  buildDefaultTeamRoles,
} from "./TeamworkComposerControl";

describe("TeamworkComposerControl", () => {
  it("renders compact inline Teamwork pill and toggles setup drawer trigger", () => {
    const onToggleEnabled = vi.fn();
    const onToggleSetup = vi.fn();

    const { rerender } = render(
      <TeamworkComposerControl
        enabled={false}
        onToggleEnabled={onToggleEnabled}
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        presets={[]}
        setupOpen={false}
        onToggleSetup={onToggleSetup}
      />,
    );

    const toggle = screen.getByRole("switch", {
      name: /enable agent teamwork/i,
    });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(toggle).toHaveTextContent("Teamwork");
    fireEvent.click(toggle);
    expect(onToggleEnabled).toHaveBeenCalledWith(true);

    rerender(
      <TeamworkComposerControl
        enabled={true}
        onToggleEnabled={onToggleEnabled}
        config={{
          presetId: null,
          roles: buildDefaultTeamRoles("a1"),
          maxParallelWorkers: 3,
          maxRetries: 2,
          autoRunPlan: false,
          autoApproveWorkers: false,
        }}
        presets={[]}
        setupOpen={true}
        onToggleSetup={onToggleSetup}
      />,
    );

    const btn = screen.getByRole("button", { name: /configure team setup/i });
    expect(btn).toHaveTextContent("4 roles");
    fireEvent.click(btn);
    expect(onToggleSetup).toHaveBeenCalled();
  });

  it("counts only enabled roles in the setup trigger and shows preset names with truncation", () => {
    const roles = buildDefaultTeamRoles("a1");
    const baseConfig = {
      maxParallelWorkers: 3,
      maxRetries: 2,
      autoRunPlan: false,
      autoApproveWorkers: false,
    };
    const { rerender } = render(
      <TeamworkComposerControl
        enabled={true}
        onToggleEnabled={vi.fn()}
        config={{ presetId: "p1", roles, ...baseConfig }}
        presets={[
          {
            id: "p1",
            name: "Extremely Long Preset Name That Should Truncate",
            description: "",
            roles_json: "[]",
            max_parallel_workers: 3,
            max_retries: 2,
            auto_run_plan: false,
            auto_approve_workers: false,
            is_default: false,
            created_at: "",
            updated_at: "",
          },
        ]}
        setupOpen={false}
        onToggleSetup={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: /configure team setup/i,
    });
    expect(trigger).toHaveTextContent(
      "Extremely Long Preset Name That Should Truncate",
    );
    expect(trigger.querySelector("span.truncate")).toHaveClass(
      "max-w-[110px]",
      "whitespace-nowrap",
    );

    // Without a preset, the trigger counts only enabled (non-skipped) roles
    rerender(
      <TeamworkComposerControl
        enabled={true}
        onToggleEnabled={vi.fn()}
        config={{
          presetId: null,
          roles: roles.map((r, i) => (i === 3 ? { ...r, enabled: false } : r)),
          ...baseConfig,
        }}
        presets={[]}
        setupOpen={false}
        onToggleSetup={vi.fn()}
      />,
    );
    expect(trigger).toHaveTextContent("3 roles");
  });
});
