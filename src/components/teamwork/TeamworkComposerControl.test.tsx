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
});
