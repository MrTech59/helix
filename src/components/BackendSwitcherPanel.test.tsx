import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BackendSwitcherPanel from "./BackendSwitcherPanel";
import * as backend from "../backend";
import * as api from "../api";
import { ANDROID_PAIRING_EVENT } from "../androidBridge";

vi.mock("../api", () => ({
  getEmbeddedServerStatus: vi.fn(),
  setEmbeddedServerConfig: vi.fn(),
  generateEmbeddedPairingCode: vi.fn(),
  listEmbeddedPairedDevices: vi.fn(),
  revokeEmbeddedPairedDevice: vi.fn(),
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
    refreshRemoteBackendInfo: vi.fn(),
    testRemoteBackendUrls: vi.fn(),
  };
});

describe("BackendSwitcherPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    delete window.HelixAndroid;
    vi.mocked(backend.isTauriEnv).mockReturnValue(true);
    vi.mocked(backend.listRemoteDevices).mockResolvedValue([]);
    vi.mocked(backend.refreshRemoteBackendInfo).mockResolvedValue(null);
    vi.mocked(backend.testRemoteBackendUrls).mockResolvedValue({
      results: [],
      selectedUrl: null,
    });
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

  it("pairs a remote server with an optional fallback URL", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();
    vi.mocked(backend.pairRemoteBackend).mockResolvedValue({
      id: "remote-1",
      name: "Helix Box",
      url: "http://127.0.0.1:7878",
      fallbackUrl: "https://helix.tail721264.ts.net",
      token: "tok",
      os: "linux",
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Add Server/i }));
    await user.type(
      screen.getByPlaceholderText("Pairing code (e.g. ABCD-1234)"),
      "ABCD-1234",
    );
    await user.type(
      screen.getByPlaceholderText(
        "Fallback URL (e.g. https://helix.tailnet.ts.net)",
      ),
      "https://helix.tail721264.ts.net/",
    );
    await user.click(screen.getByRole("button", { name: "Pair & Connect" }));

    await waitFor(() => {
      expect(backend.pairRemoteBackend).toHaveBeenCalledWith(
        "http://127.0.0.1:7878",
        "ABCD-1234",
        "Helix Desktop",
        "",
        "https://helix.tail721264.ts.net/",
      );
    });
    expect(onBackendChanged).toHaveBeenCalled();
  });

  it("edits primary and backup addresses in the dedicated modal", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-edit",
          name: "Box",
          url: "http://192.168.3.182:7878",
          fallbackUrl: "https://helix.tail721264.ts.net",
          token: "tok",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-edit");

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    expect(
      screen.getByText("Backup: https://helix.tail721264.ts.net"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Edit addresses for Box" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Edit server addresses" }),
    ).toBeInTheDocument();
    const backupInput = screen.getByPlaceholderText("Backup URL (optional)");
    await user.clear(backupInput);
    await user.type(backupInput, "https://backup.example.ts.net");
    await user.click(screen.getByRole("button", { name: "Save addresses" }));

    await waitFor(() => {
      expect(
        backend.getActiveRemoteBackend()?.fallbackUrl,
      ).toBe("https://backup.example.ts.net");
    });
    expect(
      screen.queryByRole("dialog", { name: "Edit server addresses" }),
    ).not.toBeInTheDocument();
    expect(onBackendChanged).toHaveBeenCalled();
  });

  it("tests addresses and switches to the reachable backup URL", async () => {
    const user = userEvent.setup();
    const onBackendChanged = vi.fn();
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-failover",
          name: "Box",
          url: "http://192.168.3.182:7878",
          fallbackUrl: "https://helix.tail721264.ts.net",
          token: "tok",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-failover");
    vi.mocked(backend.testRemoteBackendUrls).mockResolvedValue({
      results: [
        { url: "http://192.168.3.182:7878", ok: false, error: "offline" },
        {
          url: "https://helix.tail721264.ts.net",
          ok: true,
          status: 200,
          latencyMs: 42,
        },
      ],
      selectedUrl: "https://helix.tail721264.ts.net",
    });

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={onBackendChanged}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Test connection for Box" }),
    );

    await waitFor(() => {
      const stored = backend.getActiveRemoteBackend();
      expect(stored?.url).toBe("https://helix.tail721264.ts.net");
      expect(stored?.fallbackUrl).toBe("http://192.168.3.182:7878");
    });
    expect(backend.testRemoteBackendUrls).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "http://192.168.3.182:7878",
        fallbackUrl: "https://helix.tail721264.ts.net",
      }),
    );
    expect(onBackendChanged).toHaveBeenCalled();
  });

  it("manually switches to the backup URL", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-manual",
          name: "Box",
          url: "http://192.168.3.182:7878",
          fallbackUrl: "https://helix.tail721264.ts.net",
          token: "tok",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-manual");

    render(
      <BackendSwitcherPanel
        onClose={vi.fn()}
        onBackendChanged={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Use backup URL for Box" }),
    );

    expect(backend.getActiveRemoteBackend()?.url).toBe(
      "https://helix.tail721264.ts.net",
    );
    expect(backend.getActiveRemoteBackend()?.fallbackUrl).toBe(
      "http://192.168.3.182:7878",
    );
  });

  it("fills the Android add-server form from QR scans and remembers the last server URL", async () => {
    const user = userEvent.setup();
    vi.mocked(backend.isTauriEnv).mockReturnValue(false);
    const scanPairingQr = vi.fn();
    window.HelixAndroid = {
      getDeviceName: () => "Pixel 10 Pro XL",
      getLastServerUrl: () => "http://192.168.1.50:7878",
      scanPairingQr,
    };

    try {
      render(
        <BackendSwitcherPanel
          onClose={vi.fn()}
          onBackendChanged={vi.fn()}
        />,
      );

      await user.click(screen.getByRole("button", { name: /Add Server/i }));
      const urlInput = screen.getByPlaceholderText(
        "Server URL (e.g. http://100.x.y.z:7878)",
      );
      expect(urlInput).toHaveValue("http://192.168.1.50:7878");
      expect(screen.getByDisplayValue("Pixel 10 Pro XL")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Scan QR Code/i }));
      expect(scanPairingQr).toHaveBeenCalledTimes(1);

      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(ANDROID_PAIRING_EVENT, {
            detail: { url: "http://10.0.0.9:7878", code: "ABCD-1234" },
          }),
        );
      });

      expect(urlInput).toHaveValue("http://10.0.0.9:7878");
      expect(
        screen.getByPlaceholderText("Pairing code (e.g. ABCD-1234)"),
      ).toHaveValue("ABCD-1234");
    } finally {
      vi.mocked(backend.isTauriEnv).mockReturnValue(true);
      delete window.HelixAndroid;
    }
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
});
