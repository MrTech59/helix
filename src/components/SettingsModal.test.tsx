import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SettingsModal from "./SettingsModal";
import { DEFAULT_SETTINGS } from "../settings";

describe("SettingsModal", () => {
  it("switches tabs, toggles chat settings, disables dependent diff expansion, and resets defaults", async () => {
    const user = userEvent.setup();
    const onUpdateSettings = vi.fn();
    const onResetSettings = vi.fn();
    const onToggleDarkMode = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <SettingsModal
        settings={DEFAULT_SETTINGS}
        darkMode={true}
        onUpdateSettings={onUpdateSettings}
        onResetSettings={onResetSettings}
        onToggleDarkMode={onToggleDarkMode}
        onClose={onClose}
      />,
    );

    const thinkingSwitch = screen.getByRole("switch", {
      name: "Show thinking process",
    });
    expect(thinkingSwitch).toHaveAttribute("aria-checked", "true");
    await user.click(thinkingSwitch);
    expect(onUpdateSettings).toHaveBeenCalledWith({ showThinking: false });

    const toolSwitch = screen.getByRole("switch", {
      name: "Show tool call feedback",
    });
    await user.click(toolSwitch);
    expect(onUpdateSettings).toHaveBeenCalledWith({ showToolCalls: false });

    const diffSwitch = screen.getByRole("switch", {
      name: "Show file diffs",
    });
    await user.click(diffSwitch);
    expect(onUpdateSettings).toHaveBeenCalledWith({ showFileDiffs: false });

    rerender(
      <SettingsModal
        settings={{ ...DEFAULT_SETTINGS, showFileDiffs: false }}
        darkMode={true}
        onUpdateSettings={onUpdateSettings}
        onResetSettings={onResetSettings}
        onToggleDarkMode={onToggleDarkMode}
        onClose={onClose}
      />,
    );
    expect(
      screen.getByRole("switch", { name: "Expand file diffs by default" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("tab", { name: "Appearance" }));
    await user.click(screen.getByRole("switch", { name: "Dark theme" }));
    expect(onToggleDarkMode).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("tab", { name: "Shortcuts" }));
    expect(screen.getByText("Ctrl+,")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset to defaults" }));
    expect(onResetSettings).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
