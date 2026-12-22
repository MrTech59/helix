import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SourceControlSettingsPanel from "./SourceControlSettingsPanel";
import * as api from "../../api";

vi.mock("../../api", async () => {
  const actual = await vi.importActual<typeof import("../../api")>("../../api");
  return {
    ...actual,
    listSourceControlConfigs: vi.fn(),
    upsertSourceControlConfig: vi.fn(),
    deleteSourceControlConfig: vi.fn(),
    testSourceControlConnection: vi.fn(),
    listSecrets: vi.fn(),
  };
});

describe("SourceControlSettingsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.listSourceControlConfigs).mockResolvedValue([]);
    vi.mocked(api.listSecrets).mockResolvedValue([]);
    vi.mocked(api.testSourceControlConnection).mockResolvedValue({
      ok: true,
      provider: "github",
      host: "github.com",
      account: "octocat",
      source: "gh_cli",
      detail: "Authenticated as octocat via gh_cli.",
    });
  });

  it("renders default GitHub, GitLab, and Azure DevOps hosts without native select elements and tests connection", async () => {
    const { container } = render(<SourceControlSettingsPanel />);

    expect(await screen.findByText("github.com")).toBeInTheDocument();
    expect(screen.getByText("gitlab.com")).toBeInTheDocument();
    expect(screen.getByText("dev.azure.com")).toBeInTheDocument();
    expect(container.querySelectorAll("select")).toHaveLength(0);

    const testButtons = screen.getAllByRole("button", { name: /Test Connection/i });
    fireEvent.click(testButtons[0]);

    await waitFor(() => {
      expect(api.testSourceControlConnection).toHaveBeenCalledWith("github", "github.com", null);
    });
    expect(
      await screen.findByText(/Authenticated as octocat via gh_cli/i),
    ).toBeInTheDocument();
  });

  it("allows adding a self-hosted GitLab host via the portaled Add Host modal", async () => {
    vi.mocked(api.upsertSourceControlConfig).mockResolvedValue({
      id: "cfg-gl-1",
      provider: "gitlab",
      host: "gitlab.corp.local",
      authMode: "auto",
      tokenRef: "",
      enabled: true,
      createdAt: "",
      updatedAt: "",
    });

    render(<SourceControlSettingsPanel />);
    await screen.findByText("gitlab.com");

    fireEvent.click(screen.getByRole("button", { name: /Add Host/i }));
    fireEvent.click(screen.getByRole("button", { name: "Provider" }));
    fireEvent.click(await screen.findByRole("option", { name: "GitLab / Self-Hosted" }));

    fireEvent.change(screen.getByPlaceholderText("gitlab.company.com"), {
      target: { value: "gitlab.corp.local" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Host/i }));

    await waitFor(() => {
      expect(api.upsertSourceControlConfig).toHaveBeenCalledWith(
        "gitlab",
        "gitlab.corp.local",
        "auto",
        "",
        true,
      );
    });
  });

  it("opens portaled Add Host modal using SearchableConfigSelect and saves a custom host", async () => {
    vi.mocked(api.upsertSourceControlConfig).mockResolvedValue({
      id: "cfg-1",
      provider: "azure_devops",
      host: "ado.corp.local",
      authMode: "auto",
      tokenRef: "",
      enabled: true,
      createdAt: "",
      updatedAt: "",
    });

    render(<SourceControlSettingsPanel />);
    await screen.findByText("github.com");

    fireEvent.click(screen.getByRole("button", { name: /Add Host/i }));
    const dialog = screen.getByRole("dialog", { name: /Add Source Control Host/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog.querySelectorAll("select")).toHaveLength(0);

    // Choose Azure DevOps via SearchableConfigSelect
    fireEvent.click(screen.getByRole("button", { name: "Provider" }));
    fireEvent.click(await screen.findByRole("option", { name: "Azure DevOps" }));

    fireEvent.change(screen.getByPlaceholderText("ado.company.com"), {
      target: { value: "ado.corp.local" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Host/i }));

    await waitFor(() => {
      expect(api.upsertSourceControlConfig).toHaveBeenCalledWith(
        "azure_devops",
        "ado.corp.local",
        "auto",
        "",
        true,
      );
    });
  });
});
