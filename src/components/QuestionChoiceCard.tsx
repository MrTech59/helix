import { useState } from "react";
import { Check, CheckSquare, Circle, Dot, HelpCircle, Send, Square } from "lucide-react";
import type { Message } from "../types";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

export interface ParsedQuestion {
  question: string;
  options: string[];
  isMultiSelect: boolean;
}

interface QuestionAnswerState {
  selected: string[];
  customEnabled: boolean;
  customText: string;
}

function normalizeOption(opt: unknown): string | null {
  if (typeof opt === "string") {
    const trimmed = opt.trim();
    return trimmed || null;
  }
  if (opt && typeof opt === "object") {
    const obj = opt as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    const desc =
      typeof obj.description === "string" ? obj.description.trim() : "";
    if (label && desc) return `${label} — ${desc}`;
    if (label) return label;
    if (typeof obj.name === "string" && obj.name.trim()) return obj.name.trim();
  }
  return null;
}

function parseQuestionsFromToolCommand(raw: string): ParsedQuestion[] {
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.questions) ? parsed.questions : null;
    if (!list) return [];
    const results: ParsedQuestion[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const q = typeof obj.question === "string" ? obj.question.trim() : "";
      const rawOpts = Array.isArray(obj.options) ? obj.options : [];
      const options = rawOpts
        .map(normalizeOption)
        .filter((v): v is string => v !== null);
      if (!q || options.length === 0) continue;
      const isMultiSelect = Boolean(obj.is_multi_select ?? obj.multiSelect);
      results.push({ question: q, options, isMultiSelect });
    }
    return results;
  } catch {
    return [];
  }
}

function parseMarkdownBracketChoices(content: string): ParsedQuestion[] {
  const lines = content.split(/\r?\n/);
  const optionIndices: number[] = [];
  const options: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(?:[-*]\s+)?\[(\d+)\]\s+(.+?)\s*$/);
    if (m) {
      optionIndices.push(i);
      options.push(m[2].trim());
    }
  }

  if (options.length < 2) return [];

  let questionTitle = "Choose an option";
  for (let i = optionIndices[0] - 1; i >= 0; i--) {
    const candidate = lines[i].trim();
    if (candidate) {
      questionTitle = candidate.replace(/^#+\s*/, "");
      break;
    }
  }

  return [
    {
      question: questionTitle,
      options,
      isMultiSelect: false,
    },
  ];
}

function hasRecordedQuestionAnswer(output: unknown): boolean {
  if (typeof output !== "string") return false;
  const trimmed = output.trim();
  if (!trimmed) return false;
  // ACP ask_question responses return structured answer lines like "A1: ..."
  if (/^A\d+:/m.test(trimmed)) return true;
  try {
    const parsed = JSON.parse(trimmed);
    if (
      parsed &&
      typeof parsed === "object" &&
      ("answers" in parsed || "answer" in parsed || "selected" in parsed)
    ) {
      return true;
    }
  } catch {
    // not JSON
  }
  return false;
}

export function extractPendingQuestions(messages: Message[]): ParsedQuestion[] {
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  const tail = messages.slice(lastUserIdx + 1);

  for (let i = tail.length - 1; i >= 0; i--) {
    const msg = tail[i];
    if (msg.role !== "tool") continue;
    // Only the latest tool call in the turn can still be awaiting a user answer;
    // if subsequent tool calls ran after ask_question, the question was already answered.
    try {
      const tc = JSON.parse(msg.content) as {
        name?: string;
        title?: string;
        command?: string;
        output?: string;
      };
      const label = `${tc.name ?? ""} ${tc.title ?? ""}`;
      if (/ask.*question/i.test(label) || tc.command?.includes('"questions"')) {
        if (hasRecordedQuestionAnswer(tc.output)) {
          break;
        }
        if (typeof tc.command === "string") {
          const parsed = parseQuestionsFromToolCommand(tc.command);
          if (parsed.length > 0) return parsed;
        }
      }
    } catch {
      // ignore invalid tool JSON
    }
    break;
  }

  for (let i = tail.length - 1; i >= 0; i--) {
    const msg = tail[i];
    if (msg.role === "assistant" && msg.content.trim()) {
      const parsed = parseMarkdownBracketChoices(msg.content);
      if (parsed.length > 0) return parsed;
      break;
    }
  }

  return [];
}

interface QuestionChoiceCardProps {
  questions: ParsedQuestion[];
  disabled?: boolean;
  onSubmit: (answer: string) => void;
}

export function QuestionChoiceCard({
  questions,
  disabled = false,
  onSubmit,
}: QuestionChoiceCardProps) {
  const [answers, setAnswers] = useState<Record<number, QuestionAnswerState>>(
    {},
  );

  const getAnswer = (idx: number): QuestionAnswerState =>
    answers[idx] ?? { selected: [], customEnabled: false, customText: "" };

  const toggleOption = (qIdx: number, opt: string, isMulti: boolean) => {
    setAnswers((prev) => {
      const cur = prev[qIdx] ?? {
        selected: [],
        customEnabled: false,
        customText: "",
      };
      if (!isMulti) {
        return {
          ...prev,
          [qIdx]: { ...cur, selected: [opt], customEnabled: false },
        };
      }
      const exists = cur.selected.includes(opt);
      return {
        ...prev,
        [qIdx]: {
          ...cur,
          selected: exists
            ? cur.selected.filter((x) => x !== opt)
            : [...cur.selected, opt],
        },
      };
    });
  };

  const toggleCustom = (qIdx: number, isMulti: boolean) => {
    setAnswers((prev) => {
      const cur = prev[qIdx] ?? {
        selected: [],
        customEnabled: false,
        customText: "",
      };
      if (!isMulti) {
        return {
          ...prev,
          [qIdx]: { ...cur, selected: [], customEnabled: true },
        };
      }
      return {
        ...prev,
        [qIdx]: { ...cur, customEnabled: !cur.customEnabled },
      };
    });
  };

  const resolveAnswerText = (qIdx: number): string => {
    const a = getAnswer(qIdx);
    const parts = [...a.selected];
    if (a.customEnabled && a.customText.trim()) {
      parts.push(a.customText.trim());
    }
    return parts.join(", ");
  };

  const allAnswered =
    questions.length > 0 &&
    questions.every((_, idx) => resolveAnswerText(idx).trim().length > 0);

  const handleSubmit = () => {
    if (!allAnswered || disabled) return;
    if (questions.length === 1) {
      onSubmit(resolveAnswerText(0));
      return;
    }
    const formatted = questions
      .map((q, idx) => `${idx + 1}. ${q.question}: ${resolveAnswerText(idx)}`)
      .join("\n");
    onSubmit(formatted);
  };

  return (
    <div className="rounded-xl border border-primary/30 bg-card/90 p-3.5 space-y-4 shadow-sm text-xs">
      {questions.map((q, qIdx) => {
        const state = getAnswer(qIdx);
        return (
          <div key={`${q.question}-${qIdx}`} className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-sm text-foreground">
                <HelpCircle className="h-4 w-4 text-primary shrink-0" />
                <span>{q.question}</span>
              </div>
              <span className="text-[11px] text-muted-foreground shrink-0">
                {q.isMultiSelect ? "Select multiple" : "Select one"}
              </span>
            </div>

            <div className="space-y-1.5">
              {q.options.map((opt) => {
                const isSelected = state.selected.includes(opt);
                const isRecommended = opt.includes("(Recommended)");
                const cleanLabel = opt.replace("(Recommended)", "").trim();

                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    onClick={() => toggleOption(qIdx, opt, q.isMultiSelect)}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer",
                      isSelected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border/70 bg-background/60 hover:bg-accent/50 text-foreground/90",
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {q.isMultiSelect ? (
                        isSelected ? (
                          <CheckSquare className="h-4 w-4 text-primary shrink-0" />
                        ) : (
                          <Square className="h-4 w-4 text-muted-foreground shrink-0" />
                        )
                      ) : isSelected ? (
                        <Dot className="h-4 w-4 text-primary shrink-0 scale-150" />
                      ) : (
                        <Circle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      )}
                      <span className="break-words">{cleanLabel || opt}</span>
                    </span>
                    {isRecommended && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-medium shrink-0">
                        Recommended
                      </span>
                    )}
                  </button>
                );
              })}

              <div
                className={cn(
                  "rounded-lg border transition-colors",
                  state.customEnabled
                    ? "border-primary bg-primary/10"
                    : "border-border/70 bg-background/60",
                )}
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={state.customEnabled}
                  onClick={() => toggleCustom(qIdx, q.isMultiSelect)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-accent/40 rounded-lg cursor-pointer"
                >
                  {q.isMultiSelect ? (
                    state.customEnabled ? (
                      <CheckSquare className="h-4 w-4 text-primary shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-muted-foreground shrink-0" />
                    )
                  ) : state.customEnabled ? (
                    <Dot className="h-4 w-4 text-primary shrink-0 scale-150" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  )}
                  <span className="font-medium">Custom answer</span>
                </button>

                {state.customEnabled && (
                  <div className="px-3 pb-2.5">
                    <input
                      type="text"
                      aria-label={`Custom answer for ${q.question}`}
                      placeholder="Type your custom answer..."
                      value={state.customText}
                      disabled={disabled}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [qIdx]: {
                            ...getAnswer(qIdx),
                            customEnabled: true,
                            customText: e.target.value,
                          },
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && allAnswered) {
                          e.preventDefault();
                          handleSubmit();
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}

      <div className="flex justify-end pt-1">
        <Button
          type="button"
          size="xs"
          disabled={!allAnswered || disabled}
          onClick={handleSubmit}
        >
          {allAnswered ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          Submit answer
        </Button>
      </div>
    </div>
  );
}
