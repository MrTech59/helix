import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AppErrorBoundary from "./AppErrorBoundary";
import * as api from "../api";
import * as backend from "../backend";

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
    listRemoteDevices: vi.fn().mockResolvedValue([]),
    refreshRemoteBackendInfo: vi.fn().mockResolvedValue(null),
  };
});

function CrashingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error("Simulated render crash");
  }
  return <div>Recovered workspace</div>;
}

describe("AppErrorBoundary", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(api.getEmbeddedServerStatus).mockResolvedValue({
      enabled: false,
      running: false,
      host: "0.0.0.0",
      port: 7878,
      localUrl: "http://127.0.0.1:7878",
      lanUrl: null,
      error: null,
    });
    vi.mocked(api.listEmbeddedPairedDevices).mockResolvedValue([]);
  });

  it("renders a recovery UI instead of a blank screen and opens Backends & Paired Devices to delete a broken config", async () => {
    const user = userEvent.setup();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    localStorage.setItem(
      "helix_remote_backends",
      JSON.stringify([
        {
          id: "remote-bad",
          name: "Corrupted Server",
          url: "bad-host-no-scheme:7878",
          token: "",
        },
      ]),
    );
    localStorage.setItem("helix_active_backend", "remote-bad");

    let shouldThrow = true;
    function DynamicChild() {
      return <CrashingChild shouldThrow={shouldThrow} />;
    }

    try {
      render(
        <AppErrorBoundary>
          <DynamicChild />
        </AppErrorBoundary>,
      );

      expect(screen.getByText("Something went wrong")).toBeInTheDocument();
      expect(
        screen.getByText(/Invalid active server URL detected/i),
      ).toBeInTheDocument();
      expect(screen.getByText("Simulated render crash")).toBeInTheDocument();

      // Open Backends & Paired Devices directly from the error boundary fallback
      await user.click(
        screen.getByRole("button", { name: /Backends & Paired Devices/i }),
      );
      expect(
        screen.getByRole("dialog", { name: "Backends & Paired Devices" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Corrupted Server")).toBeInTheDocument();

      // Remove the broken config, which triggers onBackendChanged -> recovers the app
      shouldThrow = false;
      await user.click(
        screen.getByRole("button", { name: "Remove Corrupted Server" }),
      );

      expect(backend.listRemoteBackends()).toEqual([]);
      expect(await screen.findByText("Recovered workspace")).toBeInTheDocument();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
