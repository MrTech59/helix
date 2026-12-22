import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import RateLimitIndicator from "./RateLimitIndicator";
import * as api from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listSourceControlRateLimits: vi.fn(),
  };
});

describe("RateLimitIndicator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T20:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing when all matching budgets are healthy", async () => {
    vi.mocked(api.listSourceControlRateLimits).mockResolvedValue([
      {
        provider: "github",
        host: "github.com",
        resource: "core",
        limit: 5000,
        remaining: 4500,
        resetAt: "2026-12-22T21:00:00Z",
        isRateLimited: false,
        retryAfterSecs: null,
        updatedAt: "2026-12-22T20:00:00Z",
      },
    ]);

    const { container } = render(
      <RateLimitIndicator provider="github" host="github.com" />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.firstChild).toBeNull();
  });

  it("displays low-budget warning with remaining/limit and live reset countdown", async () => {
    vi.mocked(api.listSourceControlRateLimits).mockResolvedValue([
      {
        provider: "github",
        host: "github.com",
        resource: "core",
        limit: 5000,
        remaining: 75,
        resetAt: "2026-12-22T20:02:05Z",
        isRateLimited: false,
        retryAfterSecs: null,
        updatedAt: "2026-12-22T20:00:00Z",
      },
    ]);

    render(<RateLimitIndicator provider="github" host="github.com" />);
    await act(async () => {
      await Promise.resolve();
    });

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/GitHub \(core\) API budget low/i);
    expect(status).toHaveTextContent(/75\/5,000 remaining/i);
    expect(status).toHaveTextContent(/resets in 2m 5s/i);

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(status).toHaveTextContent(/resets in 2m/i);
  });

  it("displays critical rate-limited alert with retry countdown, filters by provider/host, and links to settings", async () => {
    const onOpenSettings = vi.fn();
    vi.mocked(api.listSourceControlRateLimits).mockResolvedValue([
      {
        provider: "github",
        host: "github.com",
        resource: "graphql",
        limit: 5000,
        remaining: 0,
        resetAt: null,
        isRateLimited: true,
        retryAfterSecs: 45,
        updatedAt: "2026-12-22T20:00:00Z",
      },
      {
        provider: "gitlab",
        host: "gitlab.com",
        resource: "rest",
        limit: 2000,
        remaining: 0,
        resetAt: null,
        isRateLimited: true,
        retryAfterSecs: 30,
        updatedAt: "2026-12-22T20:00:00Z",
      },
    ]);

    render(
      <RateLimitIndicator
        provider="github"
        host="github.com"
        onOpenSettings={onOpenSettings}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/GitHub \(graphql\) rate limited/i);
    expect(alert).toHaveTextContent(/0\/5,000 remaining/i);
    expect(alert).toHaveTextContent(/retry in 45s/i);
    expect(screen.queryByText(/GitLab/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Configure Auth/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
