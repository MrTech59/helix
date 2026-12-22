import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ProviderQuotaBadge from "./ProviderQuotaBadge";
import * as api from "../api";
import type { ProviderQuotaSnapshot } from "../types";

vi.mock("../api", () => ({
  getAgentProviderQuota: vi.fn(),
}));

const sampleClaudeQuota: ProviderQuotaSnapshot = {
  provider: "claude",
  label: "Claude",
  status: "warning",
  plan: "Max",
  source: "oauth_api",
  windows: [
    {
      id: "five_hour",
      label: "5-hour window",
      usedPercent: 82,
      remainingPercent: 18,
      resetInSeconds: 8100,
    },
    {
      id: "seven_day",
      label: "7-day window",
      usedPercent: 35,
      remainingPercent: 65,
      resetInSeconds: 259200,
    },
  ],
  primaryUsedPercent: 82,
  primaryRemainingPercent: 18,
  fetchedAt: "2026-12-22T12:00:00Z",
  cached: false,
};

describe("ProviderQuotaBadge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders remaining percentage and reset countdown and opens detail popover", async () => {
    const user = userEvent.setup();
    const onOpenUsageReport = vi.fn();
    vi.mocked(api.getAgentProviderQuota).mockResolvedValue(sampleClaudeQuota);

    render(
      <ProviderQuotaBadge
        agentConnectionId="agent-claude"
        onOpenUsageReport={onOpenUsageReport}
        pollIntervalMs={0}
      />,
    );

    const trigger = await screen.findByRole("button", {
      name: "Claude quota status",
    });
    expect(trigger).toHaveTextContent("Claude");
    expect(trigger).toHaveTextContent("18% left");
    expect(trigger).toHaveTextContent("2h 15m");

    await user.click(trigger);

    expect(screen.getByText("Claude Quota")).toBeInTheDocument();
    expect(screen.getByText("Max")).toBeInTheDocument();
    expect(screen.getByText("5-hour window")).toBeInTheDocument();
    expect(screen.getByText("7-day window")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Refresh provider quota" }),
    );
    await waitFor(() => {
      expect(api.getAgentProviderQuota).toHaveBeenCalledWith(
        "agent-claude",
        true,
      );
    });

    await user.click(
      screen.getByRole("button", { name: /Open Usage & Quota Breakdown/i }),
    );
    expect(onOpenUsageReport).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when provider quota is unavailable or empty", async () => {
    vi.mocked(api.getAgentProviderQuota).mockResolvedValue({
      ...sampleClaudeQuota,
      status: "unavailable",
      windows: [],
      primaryUsedPercent: null,
      primaryRemainingPercent: null,
    });

    const { container } = render(
      <ProviderQuotaBadge agentConnectionId="agent-claude" pollIntervalMs={0} />,
    );

    await waitFor(() => {
      expect(api.getAgentProviderQuota).toHaveBeenCalledWith(
        "agent-claude",
        false,
      );
    });
    expect(container).toBeEmptyDOMElement();
  });
});
