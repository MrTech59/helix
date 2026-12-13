import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlanChecklistCard from "./PlanChecklistCard";

describe("PlanChecklistCard", () => {
  it("displays progress summary, task statuses, and toggles collapse", async () => {
    const user = userEvent.setup();
    render(
      <PlanChecklistCard
        isLive
        entries={[
          { content: "Inspect protocol", status: "completed" },
          { content: "Wire streaming", status: "in_progress" },
          { content: "Run tests", status: "pending" },
        ]}
      />,
    );

    const toggle = screen.getByRole("button", { name: /Tasks/i });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("1/3 completed")).toBeInTheDocument();
    expect(screen.getByText("Inspect protocol")).toBeInTheDocument();
    expect(screen.getByText("Wire streaming")).toBeInTheDocument();
    expect(screen.getByText("Run tests")).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Inspect protocol")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Inspect protocol")).toBeInTheDocument();
  });
});
