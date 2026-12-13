import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import BackendSwitcherPanel from "./BackendSwitcherPanel";
import * as backend from "../backend";

vi.mock("../backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../backend")>();
  return {
    ...actual,
    isTauriEnv: vi.fn(() => true),
    pairRemoteBackend: vi.fn(),
    listRemoteDevices: vi.fn(),
    generateRemotePairingCode: vi.fn(),
    revokeRemoteDevice: vi.fn(),
  };
});

describe("BackendSwitcherPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(backend.listRemoteDevices).mockResolvedValue([]);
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
});
