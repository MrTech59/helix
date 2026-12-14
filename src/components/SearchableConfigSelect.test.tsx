import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SearchableConfigSelect from "./SearchableConfigSelect";
import type { ConfigOptionChoice } from "../types";

const modelChoices: ConfigOptionChoice[] = [
  {
    value: "claude-opus-4-6",
    name: "Claude Opus 4.6",
    description: "Deep reasoning model",
    group: "Anthropic",
  },
  {
    value: "claude-sonnet-4-6",
    name: "Claude Sonnet 4.6",
    description: "Balanced speed and quality",
    group: "Anthropic",
  },
  {
    value: "gemini-3-flash",
    name: "Gemini 3 Flash",
    description: "Fast multimodal model",
    group: "Google",
  },
];

describe("SearchableConfigSelect", () => {
  it("renders emptyOptionLabel when value is empty and filters model options by name, value, description, and group", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <SearchableConfigSelect
        ariaLabel="Default Model"
        optionName="Model"
        optionId="model"
        optionCategory="model"
        choices={modelChoices}
        value=""
        emptyOptionLabel="Agent default"
        onChange={onChange}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Default Model" });
    expect(trigger).toHaveTextContent("Agent default");

    await user.click(trigger);

    const searchInput = screen.getByLabelText("Filter model options");
    expect(searchInput).toBeInTheDocument();

    // Group headers rendered
    expect(screen.getByText("Anthropic")).toBeInTheDocument();
    expect(screen.getByText("Google")).toBeInTheDocument();

    // Filter by description
    await user.type(searchInput, "multimodal");
    expect(
      screen.getByRole("option", { name: /Gemini 3 Flash/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /Claude Opus 4.6/i }),
    ).not.toBeInTheDocument();

    // Filter with no match
    await user.clear(searchInput);
    await user.type(searchInput, "does-not-exist");
    expect(screen.getByText("No matching options")).toBeInTheDocument();

    // Filter by group and select with Enter
    await user.clear(searchInput);
    await user.type(searchInput, "anthropic");
    await user.keyboard("{Enter}");

    expect(onChange).toHaveBeenCalledWith("claude-opus-4-6");
    expect(
      screen.queryByLabelText("Filter model options"),
    ).not.toBeInTheDocument();
  });

  it("hides search bar for small non-model options and supports selecting emptyOptionLabel", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <SearchableConfigSelect
        ariaLabel="Default Thinking Level"
        optionName="Thinking Level"
        optionId="thought_level"
        optionCategory="thought_level"
        choices={[
          { value: "low", name: "Low" },
          { value: "medium", name: "Medium" },
          { value: "high", name: "High" },
        ]}
        value="medium"
        emptyOptionLabel="Default"
        onChange={onChange}
      />,
    );

    const trigger = screen.getByRole("button", {
      name: "Default Thinking Level",
    });
    expect(trigger).toHaveTextContent("Medium");

    await user.click(trigger);
    expect(
      screen.queryByLabelText("Filter thinking level options"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "Default" }));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("closes on Escape without propagating to parent modal and closes on outside click", async () => {
    const user = userEvent.setup();
    const parentKeyDown = vi.fn();

    render(
      <div onKeyDown={parentKeyDown}>
        <button type="button">Outside</button>
        <SearchableConfigSelect
          ariaLabel="Default Model"
          optionName="Model"
          optionId="model"
          optionCategory="model"
          choices={modelChoices}
          value="claude-opus-4-6"
          onChange={vi.fn()}
        />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Default Model" });
    await user.click(trigger);
    expect(screen.getByLabelText("Filter model options")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(
      screen.queryByLabelText("Filter model options"),
    ).not.toBeInTheDocument();
    expect(parentKeyDown).not.toHaveBeenCalled();

    // Open again and click outside
    await user.click(trigger);
    expect(screen.getByLabelText("Filter model options")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Outside" }));
    expect(
      screen.queryByLabelText("Filter model options"),
    ).not.toBeInTheDocument();
  });

  it("supports disabled choices, placeholder without an empty option, and stopPropagation", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <SearchableConfigSelect
          ariaLabel="Reassign task"
          optionName="Reassign agent"
          choices={[
            { value: "a1", name: "Broken Agent", disabled: true },
            { value: "a2", name: "Working Agent" },
          ]}
          value=""
          placeholder="Reassign agent…"
          stopPropagation
          onChange={onChange}
        />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Reassign task" });
    expect(trigger).toHaveTextContent("Reassign agent…");

    await user.click(trigger);
    expect(parentClick).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("option", { name: "Reassign agent…" }),
    ).not.toBeInTheDocument();

    const disabledOpt = screen.getByRole("option", { name: "Broken Agent" });
    expect(disabledOpt).toBeDisabled();
    await user.click(disabledOpt);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("option", { name: "Working Agent" }));
    expect(onChange).toHaveBeenCalledWith("a2");
    expect(parentClick).not.toHaveBeenCalled();
  });
});
