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
});
