import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PrFilterPresetsMenu from "./PrFilterPresetsMenu";
import { DEFAULT_PR_FILTER_STATE } from "./prFilterPresets";
import type { PrFilterPreset, PrFilterState } from "../../types";

const SAMPLE_FILTERS: PrFilterState = {
  ...DEFAULT_PR_FILTER_STATE,
  queue: "to_review",
  ciFilter: "failing",
  search: "auth",
  sortMode: "updated",
  density: "compact",
};

const PRESET_1: PrFilterPreset = {
  id: "preset-1",
  name: "Failing Reviews",
  filters: SAMPLE_FILTERS,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

const PRESET_2: PrFilterPreset = {
  id: "preset-2",
  name: "Ready to Ship",
  filters: {
    ...DEFAULT_PR_FILTER_STATE,
    queue: "ready_to_merge",
    reviewFilter: "approved",
  },
  createdAt: "2026-01-02T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
};

describe("PrFilterPresetsMenu", () => {
  it("renders empty state and closes on Escape or outside click", () => {
    render(
      <div>
        <button type="button">Outside</button>
        <PrFilterPresetsMenu
          mode="inbox"
          presets={[]}
          activePresetId={null}
          currentFilters={DEFAULT_PR_FILTER_STATE}
          onApplyPreset={vi.fn()}
          onCreatePreset={vi.fn().mockResolvedValue(undefined)}
          onUpdatePreset={vi.fn().mockResolvedValue(undefined)}
          onDeletePreset={vi.fn().mockResolvedValue(undefined)}
        />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Presets" });
    fireEvent.click(trigger);
    expect(screen.getByText("No saved presets yet")).toBeTruthy();
    expect(
      screen.getByText(/Save your current filters and view layout/i),
    ).toBeTruthy();

    // Close on Escape
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("No saved presets yet")).toBeNull();

    // Reopen and close on outside click
    fireEvent.click(trigger);
    expect(screen.getByText("No saved presets yet")).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByText("No saved presets yet")).toBeNull();
  });

  it("opens portaled z-[60] modal to save a new preset with validation and error display", async () => {
    const onCreatePreset = vi
      .fn()
      .mockRejectedValueOnce(new Error("A preset with that name already exists"))
      .mockResolvedValueOnce(PRESET_1);

    render(
      <PrFilterPresetsMenu
        mode="inbox"
        presets={[]}
        activePresetId={null}
        currentFilters={SAMPLE_FILTERS}
        onApplyPreset={vi.fn()}
        onCreatePreset={onCreatePreset}
        onUpdatePreset={vi.fn().mockResolvedValue(undefined)}
        onDeletePreset={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Presets" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Save current view/i }));

    const dialog = screen.getByRole("dialog", { name: "Save Filter Preset" });
    expect(dialog.className).toContain("z-[60]");
    expect(dialog.parentElement).toBe(document.body);

    // Preview summary chips shown
    expect(screen.getByText("Queue: To review")).toBeTruthy();
    expect(screen.getByText("CI: failing")).toBeTruthy();

    // Empty name validation
    fireEvent.click(screen.getByRole("button", { name: "Save Preset" }));
    expect(screen.getByRole("alert").textContent).toContain(
      "Preset name is required.",
    );
    expect(onCreatePreset).not.toHaveBeenCalled();

    // Duplicate name error from backend
    const input = screen.getByLabelText("Preset name");
    fireEvent.change(input, { target: { value: "Failing Reviews" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Preset" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "A preset with that name already exists",
      );
    });

    // Retry succeeds and closes modal
    fireEvent.change(input, { target: { value: "  Failing Reviews 2  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save Preset" }));

    await waitFor(() => {
      expect(onCreatePreset).toHaveBeenLastCalledWith(
        "Failing Reviews 2",
        SAMPLE_FILTERS,
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("applies a preset in 1 click", () => {
    const onApplyPreset = vi.fn();
    render(
      <PrFilterPresetsMenu
        mode="inbox"
        presets={[PRESET_1, PRESET_2]}
        activePresetId={null}
        currentFilters={DEFAULT_PR_FILTER_STATE}
        onApplyPreset={onApplyPreset}
        onCreatePreset={vi.fn().mockResolvedValue(undefined)}
        onUpdatePreset={vi.fn().mockResolvedValue(undefined)}
        onDeletePreset={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Presets" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Ready to Ship/i }));

    expect(onApplyPreset).toHaveBeenCalledWith(PRESET_2);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("shows modified badge and Update action when current filters diverge from active preset", async () => {
    const onUpdatePreset = vi.fn().mockResolvedValue(PRESET_1);
    const modifiedFilters: PrFilterState = {
      ...SAMPLE_FILTERS,
      search: "oauth-v2",
    };

    render(
      <PrFilterPresetsMenu
        mode="inbox"
        presets={[PRESET_1]}
        activePresetId={PRESET_1.id}
        currentFilters={modifiedFilters}
        onApplyPreset={vi.fn()}
        onCreatePreset={vi.fn().mockResolvedValue(undefined)}
        onUpdatePreset={onUpdatePreset}
        onDeletePreset={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: "Preset Failing Reviews (modified)",
    });
    expect(screen.getByLabelText("Modified")).toBeTruthy();

    fireEvent.click(trigger);
    const updateItem = screen.getByRole("menuitem", {
      name: /Update “Failing Reviews”/i,
    });
    fireEvent.click(updateItem);

    await waitFor(() => {
      expect(onUpdatePreset).toHaveBeenCalledWith(
        PRESET_1.id,
        PRESET_1.name,
        modifiedFilters,
      );
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });

  it("does not show modified badge in project mode when only inbox-only fields differ", () => {
    const inboxOnlyDiff: PrFilterState = {
      ...SAMPLE_FILTERS,
      projectFilter: "other-project",
      groupMode: "flat",
    };

    render(
      <PrFilterPresetsMenu
        mode="project"
        presets={[PRESET_1]}
        activePresetId={PRESET_1.id}
        currentFilters={inboxOnlyDiff}
        onApplyPreset={vi.fn()}
        onCreatePreset={vi.fn().mockResolvedValue(undefined)}
        onUpdatePreset={vi.fn().mockResolvedValue(undefined)}
        onDeletePreset={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Preset Failing Reviews" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Modified")).toBeNull();
  });

  it("renames a preset via portaled modal and deletes a preset with inline confirmation", async () => {
    const onUpdatePreset = vi.fn().mockResolvedValue(PRESET_1);
    const onDeletePreset = vi.fn().mockResolvedValue(undefined);

    render(
      <PrFilterPresetsMenu
        mode="inbox"
        presets={[PRESET_1, PRESET_2]}
        activePresetId={PRESET_1.id}
        currentFilters={SAMPLE_FILTERS}
        onApplyPreset={vi.fn()}
        onCreatePreset={vi.fn().mockResolvedValue(undefined)}
        onUpdatePreset={onUpdatePreset}
        onDeletePreset={onDeletePreset}
      />,
    );

    // Rename
    fireEvent.click(screen.getByRole("button", { name: "Preset Failing Reviews" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename Failing Reviews" }));

    const dialog = screen.getByRole("dialog", { name: "Rename Filter Preset" });
    expect(dialog.className).toContain("z-[60]");
    const input = screen.getByLabelText("Preset name") as HTMLInputElement;
    expect(input.value).toBe("Failing Reviews");

    fireEvent.change(input, { target: { value: "Urgent CI Reviews" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename Preset" }));

    await waitFor(() => {
      expect(onUpdatePreset).toHaveBeenCalledWith(
        PRESET_1.id,
        "Urgent CI Reviews",
        PRESET_1.filters,
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    // Delete with inline confirmation
    fireEvent.click(screen.getByRole("button", { name: "Preset Failing Reviews" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Ready to Ship" }));
    expect(screen.getByText(/Delete “Ready to Ship”\?/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(onDeletePreset).toHaveBeenCalledWith(PRESET_2.id);
    });
  });
});
