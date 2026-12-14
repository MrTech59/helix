import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  listSecrets: vi.fn(),
  getSecretStoreInfo: vi.fn(),
  createSecret: vi.fn(),
  updateSecret: vi.fn(),
  deleteSecret: vi.fn(),
}));

vi.mock("../api", () => ({
  listSecrets: apiMocks.listSecrets,
  getSecretStoreInfo: apiMocks.getSecretStoreInfo,
  createSecret: apiMocks.createSecret,
  updateSecret: apiMocks.updateSecret,
  deleteSecret: apiMocks.deleteSecret,
}));

import SecretsPanel from "./SecretsPanel";

describe("SecretsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.getSecretStoreInfo.mockResolvedValue({ backend: "os_keychain" });
    apiMocks.listSecrets.mockResolvedValue([
      {
        id: "sec-1",
        name: "hermes-token",
        description: "Prod gateway",
        used_by: ["ACP: Hermes Prod"],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    apiMocks.createSecret.mockResolvedValue({
      id: "sec-2",
      name: "github-pat",
      description: "GitHub MCP",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    apiMocks.updateSecret.mockResolvedValue({
      id: "sec-1",
      name: "hermes-token",
      description: "Prod gateway",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
    });
    apiMocks.deleteSecret.mockResolvedValue(undefined);
  });

  it("renders backend badge, stored secrets, and usage badges", async () => {
    render(<SecretsPanel />);

    expect(
      await screen.findByText("OS Keychain (Master Key)"),
    ).toBeInTheDocument();
    expect(screen.getByText("hermes-token")).toBeInTheDocument();
    expect(screen.getByText("ACP: Hermes Prod")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Copy {{secret:hermes-token}}" }),
    ).toBeInTheDocument();
  });

  it("normalizes name, shows live preview, creates, rotates, and confirms delete when in use", async () => {
    render(<SecretsPanel />);
    await screen.findByText("hermes-token");

    fireEvent.change(screen.getByLabelText("Secret Name"), {
      target: { value: "github pat!" },
    });
    expect(screen.getByLabelText("Secret Name")).toHaveValue("github-pat");
    expect(screen.getByText("{{secret:github-pat}}")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Secret Description"), {
      target: { value: "GitHub MCP" },
    });
    fireEvent.change(screen.getByLabelText("Secret Value"), {
      target: { value: "ghp_12345" },
    });
    fireEvent.click(screen.getByRole("button", { name: /add secret/i }));

    await waitFor(() => {
      expect(apiMocks.createSecret).toHaveBeenCalledWith(
        "github-pat",
        "ghp_12345",
        "GitHub MCP",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Rotate hermes-token" }));
    fireEvent.change(screen.getByLabelText("New value for hermes-token"), {
      target: { value: "new-token-xyz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(apiMocks.updateSecret).toHaveBeenCalledWith("sec-1", {
        value: "new-token-xyz",
      });
    });

    // Referenced secret requires inline confirmation
    fireEvent.click(screen.getByRole("button", { name: "Delete hermes-token" }));
    expect(apiMocks.deleteSecret).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Referenced by ACP: Hermes Prod/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() => {
      expect(apiMocks.deleteSecret).toHaveBeenCalledWith("sec-1");
    });
  });
});
