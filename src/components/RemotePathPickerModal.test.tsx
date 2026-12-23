import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RemotePathPickerModal from "./RemotePathPickerModal";
import * as api from "../api";
import * as backend from "../backend";
import * as projectSyncApi from "../projectSyncApi";

vi.mock("../api", () => ({
  listFilesystemEntries: vi.fn(),
  createDirectory: vi.fn(),
}));

vi.mock("../backend", () => ({
  getActiveRemoteBackend: vi.fn(),
}));

vi.mock("../projectSyncApi", () => ({
  browseRemoteWorkerDirectory: vi.fn(),
}));

describe("RemotePathPickerModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(backend.getActiveRemoteBackend).mockReturnValue({
      id: "rem-1",
      name: "Ubuntu Lab",
      url: "http://192.168.1.189:7878",
      token: "tok",
    });
  });

  it("navigates remote folders, filters entries, creates a folder, and selects it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();

    vi.mocked(api.listFilesystemEntries)
      .mockResolvedValueOnce({
        currentPath: "/home/justin",
        parentPath: "/home",
        roots: [
          { name: "Home", path: "/home/justin" },
          { name: "/", path: "/" },
        ],
        entries: [
          { name: "dev", path: "/home/justin/dev", isDir: true },
          { name: "docs", path: "/home/justin/docs", isDir: true },
        ],
      })
      .mockResolvedValueOnce({
        currentPath: "/home/justin/dev",
        parentPath: "/home/justin",
        roots: [
          { name: "Home", path: "/home/justin" },
          { name: "/", path: "/" },
        ],
        entries: [
          { name: "helix-acp", path: "/home/justin/dev/helix-acp", isDir: true },
        ],
      })
      .mockResolvedValueOnce({
        currentPath: "/home/justin/dev/new-app",
        parentPath: "/home/justin/dev",
        roots: [
          { name: "Home", path: "/home/justin" },
          { name: "/", path: "/" },
        ],
        entries: [],
      });

    vi.mocked(api.createDirectory).mockResolvedValueOnce({
      name: "new-app",
      path: "/home/justin/dev/new-app",
      isDir: true,
    });

    render(
      <RemotePathPickerModal
        mode="directory"
        onSelect={onSelect}
        onClose={onClose}
      />,
    );

    expect(
      await screen.findByText("Browsing filesystem on Ubuntu Lab"),
    ).toBeInTheDocument();

    // Filter down to "dev"
    await user.type(screen.getByLabelText("Filter entries"), "dev");
    expect(screen.queryByRole("option", { name: "docs" })).not.toBeInTheDocument();

    // Click into "dev"
    await user.click(screen.getByRole("option", { name: "dev" }));
    expect(
      await screen.findByRole("option", { name: "helix-acp" }),
    ).toBeInTheDocument();

    // Create a new folder inside /home/justin/dev
    await user.click(screen.getByRole("button", { name: /New Folder/i }));
    await user.type(screen.getByLabelText("New folder name"), "new-app");
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(api.createDirectory).toHaveBeenCalledWith(
        "/home/justin/dev",
        "new-app",
      );
    });
    expect(screen.getByLabelText("Remote path")).toHaveValue(
      "/home/justin/dev/new-app",
    );

    await user.click(
      screen.getByRole("button", { name: "Select This Folder" }),
    );
    expect(onSelect).toHaveBeenCalledWith("/home/justin/dev/new-app");
  });

  it("supports selecting files in file mode and toggling hidden entries", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    vi.mocked(api.listFilesystemEntries)
      .mockResolvedValueOnce({
        currentPath: "/usr/local/bin",
        parentPath: "/usr/local",
        roots: [{ name: "/", path: "/" }],
        entries: [
          { name: "claude", path: "/usr/local/bin/claude", isDir: false },
        ],
      })
      .mockResolvedValueOnce({
        currentPath: "/usr/local/bin",
        parentPath: "/usr/local",
        roots: [{ name: "/", path: "/" }],
        entries: [
          { name: ".hidden-bin", path: "/usr/local/bin/.hidden-bin", isDir: false },
          { name: "claude", path: "/usr/local/bin/claude", isDir: false },
        ],
      });

    render(
      <RemotePathPickerModal
        mode="file"
        initialPath="/usr/local/bin/claude"
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole("option", { name: "claude" }),
    ).toBeInTheDocument();

    // Select File is disabled until a file is chosen
    expect(screen.getByRole("button", { name: "Select File" })).toBeDisabled();

    // Toggle hidden files
    await user.click(screen.getByRole("button", { name: "Toggle hidden files" }));
    expect(
      await screen.findByRole("option", { name: ".hidden-bin" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "claude" }));
    await user.click(screen.getByRole("button", { name: "Select File" }));
    expect(onSelect).toHaveBeenCalledWith("/usr/local/bin/claude");
  });

  it("browses a specific worker node filesystem when workerNodeId is provided", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    vi.mocked(projectSyncApi.browseRemoteWorkerDirectory)
      .mockResolvedValueOnce({
        currentPath: "/home/dev",
        parentPath: "/home",
        roots: [{ name: "Home", path: "/home/dev" }],
        entries: [{ name: "repo", path: "/home/dev/repo", isDir: true }],
      })
      .mockResolvedValueOnce({
        currentPath: "/home/dev/repo",
        parentPath: "/home/dev",
        roots: [{ name: "Home", path: "/home/dev" }],
        entries: [],
      });

    render(
      <RemotePathPickerModal
        mode="directory"
        workerNodeId="node-1"
        workerNodeName="Build Linux"
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );

    expect(
      await screen.findByText("Browsing filesystem on Build Linux"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /New Folder/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "repo" }));
    await waitFor(() => {
      expect(projectSyncApi.browseRemoteWorkerDirectory).toHaveBeenCalledWith(
        "node-1",
        "/home/dev/repo",
      );
    });

    await user.click(
      screen.getByRole("button", { name: "Select This Folder" }),
    );
    expect(onSelect).toHaveBeenCalledWith("/home/dev/repo");
  });
});
