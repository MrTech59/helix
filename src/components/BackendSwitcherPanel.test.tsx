import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BackendSwitcherPanel from "./BackendSwitcherPanel";
import * as backend from "../backend";
import * as api from "../api";

vi.mock("../api", () => ({
  getEmbeddedServerStatus: vi.fn(),
  setEmbeddedServerConfig: vi.fn(),
  generateEmbeddedPairingCode: vi.fn(),
  listEmbeddedPairedDevices: vi.fn(),
  revokeEmbeddedPairedDevice: vi.fn(),
  renameEmbeddedPairedDevice: vi.fn(),
}));

vi.mock("../backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(() => true),
    pairRemoteBackend: vi.fn(),
    listRemoteDevices: vi.fn(),
    generateRemotePairingCode: vi.fn(),
    revokeRemoteDevice: vi.fn(),
    renameRemoteDevice: vi.fn(),
    refreshRemoteBackendInfo: vi.fn(),
  };
});

describe("BackendSwitcherPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(backend.listRemoteDevices).mockResolvedValue([]);
    vi.mocked(backend.refreshRemoteBackendInfo).mockResolvedValue(null);
    vi.mocked(api.getEmbeddedServerStatus).mockResolvedValue({
      enabled: false,
      running: false,
      host: "0.0.0.0",
      port: 7878,
      localUrl: "http://127.0.0.1:7878",
      lanUrl: "http://192.168.1.42:7878",
      error: null,
    });
    vi.mocked(api.listEmbeddedPairedDevices).mockResolvedValue([]);
  });

  it("pairs a remote server and triggers onBackendChanged", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();
    vi.mocked(backend.pairRemoteBackend).mockResolvedValue({
      id: "remote-1",
      name: "Linux Box",
      url: "http://10.0.0.5:7878",
      token: "tok",
      os: "linux",
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    expect(screen.getByText("Local (This machine)")).toBeInTheDocument();
    // Pairing form is not shown inline by default
    expect(
      screen.queryByPlaceholderText("Pairing code (e.g. ABCD-1234)"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Add Server/i }));

    await user.type(
      screen.getByPlaceholderText("Pairing code (e.g. ABCD-1234)"),
      "ABCD-1234",
    );
    await user.type(
      screen.getByPlaceholderText("Server label (optional)"),
      "Linux Box",
    );
    await user.click(screen.getByRole("button", { name: "Pair & Connect" }));

    await waitFor(() => {
      expect(backend.pairRemoteBackend).toHaveBeenCalledWith(
        "http://127.0.0.1:7878",
        "ABCD-1234",
        "Helix Desktop",
        "Linux Box",
      );
    });
    expect(onBackendChanged).toHaveBeenCalled();
  });

  it("generates and displays a pairing URL and QR code for the active remote backend", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-1",
          name: "Linux Box",
          url: "http://100.64.0.10:7878",
          token: "tok",
          os: "linux",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-1");

    vi.mocked(backend.generateRemotePairingCode).mockResolvedValue({
      code: "ZXCV-5678",
      expiresAt: "2026-12-13T12:10:00Z",
      pairingUrl: "http://100.64.0.10:7878/?pair=ZXCV-5678",
      qrSvg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Generate pairing code" }),
    );

    await waitFor(() => {
      expect(screen.getByText("ZXCV-5678")).toBeInTheDocument();
      expect(screen.getByLabelText("Pairing URL")).toHaveValue(
        "http://100.64.0.10:7878/?pair=ZXCV-5678",
      );
      expect(screen.getByAltText("Pairing QR code")).toBeInTheDocument();
    });
  });

  it("enables the embedded remote access server, displays URLs, and generates a pairing QR code", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setEmbeddedServerConfig).mockResolvedValue({
      enabled: true,
      running: true,
      host: "0.0.0.0",
      port: 7878,
      localUrl: "http://127.0.0.1:7878",
      lanUrl: "http://192.168.1.42:7878",
      error: null,
    });
    vi.mocked(api.generateEmbeddedPairingCode).mockResolvedValue({
      code: "QWER-9999",
      expiresAt: "2026-12-13T12:10:00Z",
      pairingUrl: "http://192.168.1.42:7878/?pair=QWER-9999",
      qrSvg: "<svg xmlns='http://www.w3.org/2000/svg'></svg>",
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={vi.fn()}
      />,
    );

    const toggle = await screen.findByRole("switch", {
      name: "Enable remote access server",
    });
    await user.click(toggle);

    await waitFor(() => {
      expect(api.setEmbeddedServerConfig).toHaveBeenCalledWith(
        true,
        "0.0.0.0",
        7878,
      );
      expect(screen.getByText("http://127.0.0.1:7878")).toBeInTheDocument();
      expect(screen.getByText("http://192.168.1.42:7878")).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole("button", { name: "Generate pairing code" }),
    );

    await waitFor(() => {
      expect(screen.getByText("QWER-9999")).toBeInTheDocument();
      expect(screen.getByLabelText("Embedded pairing URL")).toHaveValue(
        "http://192.168.1.42:7878/?pair=QWER-9999",
      );
      expect(
        screen.getByAltText("Embedded pairing QR code"),
      ).toBeInTheDocument();
    });
  });

  it("displays remote backend version badge and refreshes it from /api/health", async () => {
    const initialRemote: backend.RemoteBackend = {
      id: "remote-ver-1",
      name: "Build Server",
      url: "http://100.64.0.55:7878",
      token: "tok",
      os: "linux",
      version: "0.1.30",
    };
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([initialRemote]),
    );
    localStorage.setItem("helix_active_backend", "local");

    vi.mocked(backend.refreshRemoteBackendInfo).mockImplementation(async (b) => {
      const upgraded = { ...b, version: "0.2.1" };
      localStorage.setItem("helix_remote_backends", JSON.stringify([upgraded]));
      return upgraded;
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={vi.fn()}
      />,
    );

    expect(await screen.findByText("v0.2.1")).toBeInTheDocument();
    expect(backend.refreshRemoteBackendInfo).toHaveBeenCalledWith(initialRemote);
  });

  it("renames a paired device for the active remote backend", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-1",
          name: "Linux Box",
          url: "http://100.64.0.10:7878",
          token: "tok",
          os: "linux",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-1");

    vi.mocked(backend.listRemoteDevices).mockResolvedValue([
      {
        id: "dev-1",
        device_id: "device-12345678",
        device_name: "Old Phone",
        created_at: "2026-01-01T00:00:00Z",
        last_seen_at: "2026-01-02T00:00:00Z",
      },
    ]);
    vi.mocked(backend.renameRemoteDevice).mockResolvedValue({
      id: "dev-1",
      device_id: "device-12345678",
      device_name: "My iPhone",
      created_at: "2026-01-01T00:00:00Z",
      last_seen_at: "2026-01-02T00:00:00Z",
    });

    render(
      <BackendSwitcherPanel onClose={vi.fn()} onBackendChanged={vi.fn()} />,
    );

    expect(await screen.findByText("Old Phone")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Rename" }));

    const dialog = await screen.findByRole("dialog", { name: "Rename paired device" });
    const input = within(dialog).getByLabelText("Device name");
    await user.clear(input);
    await user.type(input, "My iPhone");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(backend.renameRemoteDevice).toHaveBeenCalledWith(
        expect.objectContaining({ id: "remote-1" }),
        "dev-1",
        "My iPhone",
      );
    });
    expect(await screen.findByText("My iPhone")).toBeInTheDocument();
    expect(screen.queryByText("Old Phone")).not.toBeInTheDocument();
  });

  it("renames an embedded paired device", async () => {
    const user = userEvent.setup();
    vi.mocked(api.getEmbeddedServerStatus).mockResolvedValue({
      enabled: true,
      running: true,
      host: "0.0.0.0",
      port: 7878,
      localUrl: "http://127.0.0.1:7878",
      lanUrl: "http://192.168.1.42:7878",
      error: null,
    });
    vi.mocked(api.listEmbeddedPairedDevices).mockResolvedValue([
      {
        id: "edev-1",
        device_id: "embedded-12345678",
        device_name: "Old Browser",
        created_at: "2026-01-01T00:00:00Z",
        last_seen_at: "2026-01-02T00:00:00Z",
      },
    ]);
    vi.mocked(api.renameEmbeddedPairedDevice).mockResolvedValue({
      id: "edev-1",
      device_id: "embedded-12345678",
      device_name: "Living Room",
      created_at: "2026-01-01T00:00:00Z",
      last_seen_at: "2026-01-02T00:00:00Z",
    });

    render(<BackendSwitcherPanel onClose={vi.fn()} onBackendChanged={vi.fn()} />);

    expect(await screen.findByText("Old Browser")).toBeInTheDocument();
    // First rename button is for the embedded device in this render.
    await user.click(screen.getByRole("button", { name: "Rename" }));

    const dialog = await screen.findByRole("dialog", { name: "Rename paired device" });
    const input = within(dialog).getByLabelText("Device name");
    await user.clear(input);
    await user.type(input, "Living Room");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(api.renameEmbeddedPairedDevice).toHaveBeenCalledWith("edev-1", "Living Room");
    });
    expect(await screen.findByText("Living Room")).toBeInTheDocument();
  });

  it("rejects saving a remote server URL without http:// and never persists invalid config", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Add Server/i }));

    const urlInput = screen.getByLabelText("Server URL");
    await user.clear(urlInput);
    await user.type(urlInput, "192.168.1.50:7878");
    await user.type(
      screen.getByPlaceholderText("Pairing code (e.g. ABCD-1234)"),
      "ABCD-1234",
    );
    await user.click(screen.getByRole("button", { name: "Pair & Connect" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /must start with http:\/\/ or https:\/\//i,
    );
    expect(backend.pairRemoteBackend).not.toHaveBeenCalled();
    expect(onBackendChanged).not.toHaveBeenCalled();
    expect(backend.listRemoteBackends()).toEqual([]);
  });

  it("survives corrupted persisted backend config without crashing and allows editing or deleting it", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();

    // Simulate an already-corrupted persisted server config missing http://
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-broken",
          name: "Broken Box",
          url: "myserver:7878",
          token: "",
          version: 42,
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-broken");

    // Even if listRemoteDevices were mocked to return a non-array object (the historical crash trigger),
    // the panel must not crash.
    vi.mocked(backend.listRemoteDevices).mockResolvedValue(
      {} as unknown as backend.PairedDeviceInfo[],
    );

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Backends & Paired Devices" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Broken Box")).toBeInTheDocument();
    expect(screen.getByText("Invalid URL")).toBeInTheDocument();
    expect(
      screen.getByText(/Active server configuration has an invalid URL/i),
    ).toBeInTheDocument();
    expect(backend.listRemoteDevices).not.toHaveBeenCalled();
    expect(backend.refreshRemoteBackendInfo).not.toHaveBeenCalled();

    // Edit modal validates before saving and lets the user fix the URL
    await user.click(screen.getByRole("button", { name: "Edit Broken Box" }));
    const editDialog = screen.getByRole("dialog", {
      name: "Edit remote Helix server",
    });
    expect(editDialog).toBeInTheDocument();

    const editUrlInput = within(editDialog).getByLabelText("Server URL");
    await user.clear(editUrlInput);
    await user.type(editUrlInput, "still-missing-scheme");
    await user.click(
      within(editDialog).getByRole("button", { name: "Save Changes" }),
    );

    expect(within(editDialog).getByRole("alert")).toHaveTextContent(
      /Server URL must start with http:\/\/ or https:\/\//i,
    );
    expect(backend.listRemoteBackends()[0].url).toBe("myserver:7878");

    // Now provide a valid http:// URL and save
    await user.clear(editUrlInput);
    await user.type(editUrlInput, "http://myserver:7878");
    await user.click(
      within(editDialog).getByRole("button", { name: "Save Changes" }),
    );

    await waitFor(() => {
      expect(backend.listRemoteBackends()[0].url).toBe("http://myserver:7878");
    });
    expect(onBackendChanged).toHaveBeenCalled();
    expect(screen.queryByText("Invalid URL")).not.toBeInTheDocument();

    // User can also delete the server entry cleanly
    await user.click(screen.getByRole("button", { name: "Remove Broken Box" }));
    expect(backend.listRemoteBackends()).toEqual([]);
  });
});
