import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TagManagerModal from "./TagManagerModal";
import type { Tag } from "../types";

const sampleTag: Tag = {
  id: "t1",
  name: "Bug",
  color: "#ef4444",
  createdAt: "2026-12-22T00:00:00Z",
  updatedAt: "2026-12-22T00:00:00Z",
};

describe("TagManagerModal", () => {
  it("creates, edits, and deletes conversation tags", async () => {
    const user = userEvent.setup();
    const onCreateTag = vi.fn().mockResolvedValue({
      ...sampleTag,
      id: "t2",
      name: "Research",
      color: "#10b981",
    });
    const onUpdateTag = vi.fn().mockResolvedValue({
      ...sampleTag,
      name: "Critical Bug",
    });
    const onDeleteTag = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <TagManagerModal
        tags={[sampleTag]}
        onCreateTag={onCreateTag}
        onUpdateTag={onUpdateTag}
        onDeleteTag={onDeleteTag}
        onClose={onClose}
      />,
    );

    // Create a new tag
    await user.click(screen.getByRole("button", { name: "New tag" }));
    await user.type(screen.getByLabelText("Tag name"), "Research");
    await user.click(screen.getByRole("button", { name: "Select color #10b981" }));
    await user.click(screen.getByRole("button", { name: "Create tag" }));
    expect(onCreateTag).toHaveBeenCalledWith("Research", "#10b981");

    // Edit existing tag
    await user.click(screen.getByRole("button", { name: "Edit tag Bug" }));
    const editInput = screen.getByLabelText("Edit tag name");
    await user.clear(editInput);
    await user.type(editInput, "Critical Bug");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onUpdateTag).toHaveBeenCalledWith("t1", "Critical Bug", "#ef4444");

    // Delete existing tag
    await user.click(screen.getByRole("button", { name: "Delete tag Bug" }));
    expect(onDeleteTag).toHaveBeenCalledWith("t1");
  });
});
