import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import VoiceSettingsPanel from "./VoiceSettingsPanel";
import * as api from "../api";
import * as backend from "../backend";
import type { VoiceModelStatus } from "../types";

const notInstalled: VoiceModelStatus = {
  modelId: "parakeet-tdt-0.6b-v3-int8",
  modelName: "NVIDIA Parakeet TDT 0.6B v3 (INT8)",
  installed: false,
  loaded: false,
  downloading: false,
  downloadedBytes: 0,
  totalBytes: 670_000_000,
  sizeOnDiskBytes: 0,
  modelDir: "C:/Users/test/AppData/helix/voice/models/parakeet-tdt-0.6b-v3-int8",
};

const installed: VoiceModelStatus = {
  ...notInstalled,
  installed: true,
  downloadedBytes: 670_000_000,
  sizeOnDiskBytes: 670_000_000,
};

describe("VoiceSettingsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(backend, "backendListen").mockResolvedValue(() => {});
  });

  it("shows download button when not installed and triggers download", async () => {
    vi.spyOn(api, "getVoiceStatus").mockResolvedValue(notInstalled);
    const downloadSpy = vi
      .spyOn(api, "downloadVoiceModel")
      .mockResolvedValue(installed);

    render(<VoiceSettingsPanel />);

    await waitFor(() => {
      expect(screen.getByText("Not downloaded")).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Download Model/i }),
    );

    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Installed")).toBeInTheDocument();
    });
  });

  it("allows deleting an installed model with confirmation", async () => {
    vi.spyOn(api, "getVoiceStatus").mockResolvedValue(installed);
    const deleteSpy = vi
      .spyOn(api, "deleteVoiceModel")
      .mockResolvedValue(notInstalled);

    render(<VoiceSettingsPanel />);

    await waitFor(() => {
      expect(screen.getByText("Installed")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Delete Model/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm Delete/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Not downloaded")).toBeInTheDocument();
    });
  });
});
