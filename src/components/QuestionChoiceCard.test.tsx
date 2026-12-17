import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  extractPendingQuestions,
  QuestionChoiceCard,
} from "./QuestionChoiceCard";
import type { Message } from "../types";

const mkMsg = (
  id: string,
  role: string,
  content: string,
): Message => ({
  id,
  session_id: "s1",
  role,
  content,
  created_at: "2026-01-01T00:00:00Z",
});

describe("extractPendingQuestions", () => {
  it("parses structured ask_question tool calls and clears after a subsequent user reply", () => {
    const toolMsg = mkMsg(
      "m-tool",
      "tool",
      JSON.stringify({
        toolCallId: "tc1",
        name: "ask_question",
        title: "Run ask_question",
        status: "completed",
        command: JSON.stringify({
          questions: [
            {
              question: "Pick a direction?",
              is_multi_select: false,
              options: [
                "(Recommended) Gameplay mechanics",
                "Visual polish",
              ],
            },
          ],
        }),
      }),
    );

    const parsed = extractPendingQuestions([mkMsg("m0", "user", "hi"), toolMsg]);
    expect(parsed).toEqual([
      {
        question: "Pick a direction?",
        isMultiSelect: false,
        options: ["(Recommended) Gameplay mechanics", "Visual polish"],
      },
    ]);

    const afterReply = extractPendingQuestions([
      mkMsg("m0", "user", "hi"),
      toolMsg,
      mkMsg("m1", "user", "Visual polish"),
    ]);
    expect(afterReply).toEqual([]);
  });

  it("does not re-show ask_question after subsequent tool calls or recorded answers in the same turn", () => {
    const askTool = mkMsg(
      "m-ask",
      "tool",
      JSON.stringify({
        toolCallId: "tc1",
        name: "ask_question",
        title: "Run ask_question",
        status: "completed",
        command: JSON.stringify({
          questions: [
            {
              question: "Which feature?",
              is_multi_select: false,
              options: ["All of them", "Just macros"],
            },
          ],
        }),
      }),
    );

    const laterTool = mkMsg(
      "m-edit",
      "tool",
      JSON.stringify({
        toolCallId: "tc2",
        name: "edit_file",
        title: "Edit file",
        status: "completed",
      }),
    );

    expect(
      extractPendingQuestions([
        mkMsg("m0", "user", "go"),
        askTool,
        laterTool,
        mkMsg("m2", "assistant", "Done implementing!"),
      ]),
    ).toEqual([]);

    const answeredAskTool = mkMsg(
      "m-ask-answered",
      "tool",
      JSON.stringify({
        toolCallId: "tc3",
        name: "ask_question",
        title: "Run ask_question",
        status: "completed",
        command: JSON.stringify({
          questions: [
            {
              question: "Which feature?",
              is_multi_select: false,
              options: ["All of them", "Just macros"],
            },
          ],
        }),
        output: "Duration: 1m25s\nA1: 1. Which feature?: All of them",
      }),
    );

    expect(
      extractPendingQuestions([
        mkMsg("m0", "user", "go"),
        answeredAskTool,
        mkMsg("m2", "assistant", "Got it!"),
      ]),
    ).toEqual([]);
  });

  it("falls back to markdown [1] / [2] choices from assistant message", () => {
    const parsed = extractPendingQuestions([
      mkMsg("u1", "user", "next?"),
      mkMsg(
        "a1",
        "assistant",
        "What direction do you want to take next?\n- [1] Gameplay\n- [2] Visuals",
      ),
    ]);

    expect(parsed).toEqual([
      {
        question: "What direction do you want to take next?",
        isMultiSelect: false,
        options: ["Gameplay", "Visuals"],
      },
    ]);
  });
});

describe("QuestionChoiceCard", () => {
  it("supports single-select and custom answer submission", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <QuestionChoiceCard
        questions={[
          {
            question: "Pick one",
            isMultiSelect: false,
            options: ["(Recommended) Alpha", "Beta"],
          },
        ]}
        onSubmit={onSubmit}
      />,
    );

    const submit = screen.getByRole("button", { name: "Submit answer" });
    expect(submit).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Alpha/i }));
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /Custom answer/i }));
    expect(submit).toBeDisabled();

    await user.type(
      screen.getByRole("textbox", { name: "Custom answer for Pick one" }),
      "My own idea",
    );
    await user.click(submit);

    expect(onSubmit).toHaveBeenCalledWith("My own idea");
  });

  it("supports multi-select with multiple options and custom answer combined", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <QuestionChoiceCard
        questions={[
          {
            question: "Pick features",
            isMultiSelect: true,
            options: ["Sound", "Particles", "High scores"],
          },
        ]}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByText("Select multiple")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sound" }));
    await user.click(screen.getByRole("button", { name: "High scores" }));
    await user.click(screen.getByRole("button", { name: /Custom answer/i }));
    await user.type(
      screen.getByRole("textbox", { name: "Custom answer for Pick features" }),
      "Replay mode",
    );

    await user.click(screen.getByRole("button", { name: "Submit answer" }));
    expect(onSubmit).toHaveBeenCalledWith("Sound, High scores, Replay mode");
  });
});
