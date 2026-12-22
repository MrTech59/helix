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

  it("configures GitHub App auth via SearchableConfigSelect, saves App ID, Installation ID, and PEM secret, and runs Test Connection", async () => {
    vi.mocked(api.listSecrets).mockResolvedValue([
      {
        id: "sec-pem-1",
        name: "github-app-pem",
        description: "GitHub App private key",
        created_at: "",
        updated_at: "",
        used_by: [],
      },
    ]);

    let savedConfig = {
      id: "cfg-gh-1",
      provider: "github",
      host: "github.com",
      authMode: "auto",
      tokenRef: "",
      appId: null as string | null,
      installationId: null as string | null,
      enabled: true,
      createdAt: "",
      updatedAt: "",
    };

    vi.mocked(api.listSourceControlConfigs).mockImplementation(async () => [savedConfig]);
    vi.mocked(api.upsertSourceControlConfig).mockImplementation(
      async (provider, host, authMode, tokenRef, enabled, appId, installationId) => {
        savedConfig = {
          ...savedConfig,
          provider,
          host,
          authMode,
          tokenRef,
          enabled,
          appId: appId ?? null,
          installationId: installationId ?? null,
        };
        return savedConfig;
      },
    );
    vi.mocked(api.testSourceControlConnection).mockResolvedValue({
      ok: true,
      provider: "github",
      host: "github.com",
      account: "github-app",
      source: "github_app",
      detail: "Authenticated via GitHub App installation token.",
    });

    const { container } = render(<SourceControlSettingsPanel />);
    expect(await screen.findByText("github.com")).toBeInTheDocument();
    expect(container.querySelectorAll("select")).toHaveLength(0);

    // Select GitHub App auth mode via SearchableConfigSelect
    fireEvent.click(screen.getByRole("button", { name: "Auth mode for github.com" }));
    fireEvent.click(
      await screen.findByRole("option", { name: "GitHub App (Installation Token)" }),
    );

    await waitFor(() => {
      expect(api.upsertSourceControlConfig).toHaveBeenCalledWith(
        "github",
        "github.com",
        "github_app",
        "",
        true,
        null,
        null,
      );
    });

    // App ID, Installation ID, and Private Key PEM fields should now be visible
    const appIdInput = await screen.findByLabelText("GitHub App ID for github.com");
    const installIdInput = screen.getByLabelText("GitHub App Installation ID for github.com");
    fireEvent.change(appIdInput, { target: { value: "123456" } });
    fireEvent.change(installIdInput, { target: { value: "98765432" } });

    // Select existing PEM secret via SecretFieldInput
    fireEvent.click(
      screen.getByRole("button", {
        name: /Select existing secret for Private Key PEM for github\.com/i,
      }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "github-app-pem" }));

    await waitFor(() => {
      expect(api.upsertSourceControlConfig).toHaveBeenLastCalledWith(
        "github",
        "github.com",
        "github_app",
        "{{secret:github-app-pem}}",
        true,
        "123456",
        "98765432",
      );
    });

    // Run Test Connection
    const testButtons = screen.getAllByRole("button", { name: /Test Connection/i });
    fireEvent.click(testButtons[0]);

    await waitFor(() => {
      expect(api.testSourceControlConnection).toHaveBeenCalledWith(
        "github",
        "github.com",
        null,
      );
    });
    expect(
      await screen.findByText(/Authenticated via GitHub App installation token/i),
    ).toBeInTheDocument();
    expect(container.querySelectorAll("select")).toHaveLength(0);
  });
});
