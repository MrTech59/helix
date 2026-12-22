import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import UsageReportModal from "./UsageReportModal";
import * as api from "../api";
import type { ProviderQuotaReport, UsageReport } from "../types";

vi.mock("../api", () => ({
  getUsageReport: vi.fn(),
  getProviderQuotas: vi.fn(),
}));

const sampleQuotaReport: ProviderQuotaReport = {
  updatedAt: "2026-12-22T12:00:00Z",
  providers: [
    {
      provider: "claude",
      label: "Claude",
      status: "ok",
      plan: "Pro",
      source: "oauth_api",
      windows: [
        {
          id: "five_hour",
          label: "5-hour window",
          usedPercent: 28,
          remainingPercent: 72,
          resetInSeconds: 5400,
        },
      ],
      primaryUsedPercent: 28,
      primaryRemainingPercent: 72,
      fetchedAt: "2026-12-22T12:00:00Z",
      cached: false,
    },
    {
      provider: "codex",
      label: "Codex",
      status: "unavailable",
      source: "unavailable",
      windows: [],
      fetchedAt: "2026-12-22T12:00:00Z",
      cached: false,
      error: "No local Codex credentials",
    },
  ],
};

const sampleReport7d: UsageReport = {
  timeframe: "7d",
  totalSessions: 3,
  totalTurns: 12,
  totalSteps: 34,
  totalLlmMs: 20000,
  totalToolMs: 5000,
  avgTtftMs: 320,
  avgTps: 215,
  inputTokens: 10000,
  outputTokens: 4300,
  cachedReadTokens: 8000,
  totalTokens: 14300,
  cacheHitPercent: 80,
  daily: [
    {
      date: "2026-12-12",
      turns: 5,
      steps: 14,
      totalTokens: 6000,
      llmMs: 8000,
      toolMs: 2000,
    },
    {
      date: "2026-12-13",
      turns: 7,
      steps: 20,
      totalTokens: 8300,
      llmMs: 12000,
      toolMs: 3000,
    },
  ],
  byAgent: [
    {
      agentName: "OMP",
      modelId: "kimi-k2.7",
      turns: 12,
      steps: 34,
      totalTokens: 14300,
      outputTokens: 4300,
      llmMs: 20000,
      avgTps: 215,
    },
  ],
  topSessions: [
    {
      sessionId: "s-top",
      sessionTitle: "Build Usage Report",
      projectName: "Helix",
      turns: 8,
      steps: 22,
      totalTokens: 10500,
      llmMs: 14000,
      toolMs: 3500,
      lastActiveAt: "2026-12-13T17:00:00Z",
    },
  ],
};

describe("UsageReportModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getUsageReport).mockResolvedValue(sampleReport7d);
    vi.mocked(api.getProviderQuotas).mockResolvedValue(sampleQuotaReport);
  });

  it("renders global statistics, switches timeframes, and opens top sessions", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onOpenSessionById = vi.fn();

    render(
      <UsageReportModal
        onClose={onClose}
        onOpenSessionById={onOpenSessionById}
      />,
    );

    expect(await screen.findByText("12 turns · 34 steps")).toBeInTheDocument();
    expect(screen.getByText("14K tok")).toBeInTheDocument();
    expect(screen.getByText("215 tok/s")).toBeInTheDocument();
    expect(screen.getByText("OMP")).toBeInTheDocument();
    expect(screen.getByText("Build Usage Report")).toBeInTheDocument();

    vi.mocked(api.getUsageReport).mockResolvedValueOnce({
      ...sampleReport7d,
      timeframe: "30d",
      totalTurns: 25,
      totalSteps: 60,
    });
    await user.click(screen.getByRole("button", { name: "30d" }));

    await waitFor(() => {
      expect(api.getUsageReport).toHaveBeenCalledWith("30d");
      expect(screen.getByText("25 turns · 60 steps")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /Build Usage Report/ }));
    expect(onOpenSessionById).toHaveBeenCalledWith("s-top");
    expect(onClose).toHaveBeenCalled();
  });

  it("renders empty state when no turns are recorded", async () => {
    vi.mocked(api.getUsageReport).mockResolvedValueOnce({
      ...sampleReport7d,
      totalSessions: 0,
      totalTurns: 0,
      totalSteps: 0,
      totalTokens: 0,
      daily: [],
      byAgent: [],
      topSessions: [],
    });

    render(<UsageReportModal onClose={vi.fn()} />);

    expect(
      await screen.findByText("No recorded turns yet"),
    ).toBeInTheDocument();
  });

  it("renders provider rate-limit & quota breakdown and supports manual refresh", async () => {
    const user = userEvent.setup();
    render(<UsageReportModal onClose={vi.fn()} />);

    expect(
      await screen.findByText("Provider Rate Limits & Quotas"),
    ).toBeInTheDocument();
    expect(await screen.findByTestId("quota-card-claude")).toBeInTheDocument();
    expect(screen.getByText("5-hour window")).toBeInTheDocument();
    expect(screen.getByText("72% left")).toBeInTheDocument();
    expect(screen.getByText("28% used · resets in 1h 30m")).toBeInTheDocument();
    expect(screen.getByText("Codex")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Refresh provider quotas" }),
    );
    await waitFor(() => {
      expect(api.getProviderQuotas).toHaveBeenCalledWith(true);
    });
  });
});
