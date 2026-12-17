import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  extractPendingQuestions,
  extractQuestionsForAssistantMessage,
  QuestionChoiceCard,
  stripRenderedQuestionsFromContent,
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

describe("stripRenderedQuestionsFromContent", () => {
  it("strips inline-appended and standalone question prompts + bracket options while keeping intro prose", () => {
    const content = [
      "Other suggestions for quick project scanning:",
      "1. Collapse / Expand All toggle",
      "",
      "Let me know which combination you want: What should the default expand/collapse state be?",
      "",
      "- [1] (Recommended) All collapsed by default",
      "- [2] Only active project expanded",
      "- [3] Keep current default",
      "",
      "Which extra improvements should we include?",
      "",
      "- [1] Activity dot + chat count",
      "- [2] Accordion mode",
    ].join("\n");

    const questions = [
      {
        question: "What should the default expand/collapse state be?",
        isMultiSelect: false,
        options: [
          "(Recommended) All collapsed by default",
          "Only active project expanded",
          "Keep current default",
        ],
      },
      {
        question: "Which extra improvements should we include?",
        isMultiSelect: true,
        options: ["Activity dot + chat count", "Accordion mode"],
      },
    ];

    expect(stripRenderedQuestionsFromContent(content, questions)).toBe(
      [
        "Other suggestions for quick project scanning:",
        "1. Collapse / Expand All toggle",
        "",
        "Let me know which combination you want:",
      ].join("\n"),
    );
  });

  it("returns an empty string when the message only contains the rendered question and options", () => {
    const content =
      "What direction do you want to take next?\n- [1] Gameplay\n- [2] Visuals";
    const questions = [
      {
        question: "What direction do you want to take next?",
        isMultiSelect: false,
        options: ["Gameplay", "Visuals"],
      },
    ];

    expect(stripRenderedQuestionsFromContent(content, questions)).toBe("");
  });

  it("preserves unrelated prose and non-matching numbered lists", () => {
    const content = "Here are the steps:\n- [1] Unrelated item\n- [2] Another item";
    const questions = [
      {
        question: "Pick a color?",
        isMultiSelect: false,
        options: ["Red", "Blue"],
      },
    ];

    expect(stripRenderedQuestionsFromContent(content, questions)).toBe(content);
  });

  it("does not re-show QuestionChoiceCard after Turn 2 completes the same ask_question toolCallId and keeps Turn 1 fallback text stripped", () => {
    const questionCmd = JSON.stringify({
      questions: [
        {
          question: "What is your go-to morning drink?",
          is_multi_select: false,
          options: ["(Recommended) Coffee", "Tea"],
        },
      ],
    });

    const messages: Message[] = [
      mkMsg("u1", "user", "ask me a random question"),
      mkMsg(
        "t1",
        "tool",
        JSON.stringify({
          toolCallId: "tc-q1",
          name: "ask_question",
          title: "Run ask_question",
          status: "pending",
          command: questionCmd,
        }),
      ),
      mkMsg(
        "a1",
        "assistant",
        "What is your go-to morning drink?\n\n- [1] (Recommended) Coffee\n- [2] Tea",
      ),
      mkMsg("u2", "user", "(Recommended) Coffee"),
      mkMsg(
        "t2",
        "tool",
        JSON.stringify({
          toolCallId: "tc-q1",
          name: "ask_question",
          title: "Run ask_question",
          status: "completed",
          command: questionCmd,
        }),
      ),
      mkMsg(
        "a2",
        "assistant",
        "Coffee is a classic choice! Let me know what you'd like to work on next.",
      ),
    ];

    // Turn 2's completed update for tc-q1 must NOT re-trigger QuestionChoiceCard
    expect(extractPendingQuestions(messages)).toEqual([]);

    // Turn 1's assistant message (index 2) still resolves Turn 1's questions so
    // its duplicated plain text remains stripped even after Turn 2
    const turn1Questions = extractQuestionsForAssistantMessage(messages, 2);
    expect(turn1Questions).toHaveLength(1);
    expect(
      stripRenderedQuestionsFromContent(messages[2].content, turn1Questions),
    ).toBe("");

    // Turn 2's assistant reply (index 5) is untouched
    const turn2Questions = extractQuestionsForAssistantMessage(messages, 5);
    expect(
      stripRenderedQuestionsFromContent(messages[5].content, turn2Questions),
    ).toBe(
      "Coffee is a classic choice! Let me know what you'd like to work on next.",
    );
  });
});
