import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SessionSourceControlChips from "./SessionSourceControlChips";
import * as api from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listSessionSourceControlLinks: vi.fn(),
  };
});

describe("SessionSourceControlChips", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens linked pull request in-app via onOpenPullRequest and provides secondary browser link", async () => {
    const onOpenPullRequest = vi.fn();
    vi.mocked(api.listSessionSourceControlLinks).mockResolvedValue([
      {
        id: "link-1",
        sessionId: "sess-1",
        linkType: "pull_request",
        provider: "github",
        host: "github.com",
        scope: "toolsmith-dev/helix",
        itemKey: "5",
        title: "Voice controller",
        url: "https://github.com/toolsmith-dev/helix/pull/5",
        state: "merged",
        linkSource: "checkout",
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "link-2",
        sessionId: "sess-1",
        linkType: "issue",
        provider: "github",
        host: "github.com",
        scope: "toolsmith-dev/helix",
        itemKey: "12",
        title: "Bug report",
        url: "https://github.com/toolsmith-dev/helix/issues/12",
        state: "open",
        linkSource: "manual",
        createdAt: "",
        updatedAt: "",
      },
    ]);

    render(
      <SessionSourceControlChips
        sessionId="sess-1"
        onOpenPullRequest={onOpenPullRequest}
      />,
    );

    const prBtn = await screen.findByRole("button", { name: /PR #5/i });
    fireEvent.click(prBtn);
    expect(onOpenPullRequest).toHaveBeenCalledWith(
      expect.objectContaining({ itemKey: "5", state: "merged" }),
    );

    // Secondary external link exists
    const extLink = screen.getByRole("link", { name: /Open PR #5 in browser/i });
    expect(extLink).toHaveAttribute("href", "https://github.com/toolsmith-dev/helix/pull/5");

    // Issue chip still links externally
    expect(screen.getByRole("link", { name: /#12/i })).toBeInTheDocument();
  });

  it("wires one-click Fix Failing Checks and Address PR Review Comments actions on open PR chips", async () => {
    const onOpenPullRequest = vi.fn();
    const onFixFailingChecks = vi.fn();
    const onAddressPrReviewComments = vi.fn();

    vi.mocked(api.listSessionSourceControlLinks).mockResolvedValue([
      {
        id: "link-open-pr",
        sessionId: "sess-2",
        linkType: "pull_request",
        provider: "github",
        host: "github.com",
        scope: "toolsmith-dev/helix",
        itemKey: "22",
        title: "Inline diff annotations",
        url: "https://github.com/toolsmith-dev/helix/pull/22",
        state: "open",
        linkSource: "manual",
        createdAt: "",
        updatedAt: "",
      },
    ]);

    render(
      <SessionSourceControlChips
        sessionId="sess-2"
        onOpenPullRequest={onOpenPullRequest}
        onFixFailingChecks={onFixFailingChecks}
        onAddressPrReviewComments={onAddressPrReviewComments}
      />,
    );

    const fixBtn = await screen.findByRole("button", {
      name: "Fix failing checks for PR #22",
    });
    fireEvent.click(fixBtn);
    expect(onFixFailingChecks).toHaveBeenCalledWith(22);

    const reviewBtn = screen.getByRole("button", {
      name: "Address PR review comments for PR #22",
    });
    fireEvent.click(reviewBtn);
    expect(onAddressPrReviewComments).toHaveBeenCalledWith(22);
    expect(onOpenPullRequest).not.toHaveBeenCalled();
  });
});
