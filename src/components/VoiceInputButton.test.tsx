import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import VoiceInputButton from "./VoiceInputButton";
import * as api from "../api";
import * as backend from "../backend";
import type { VoiceModelStatus } from "../types";

const mockRecorderStart = vi.fn();
const mockRecorderStop = vi.fn();
const mockRecorderCancel = vi.fn();

vi.mock("../utils/voiceRecorder", () => ({
  VoiceRecorder: class {
    start = mockRecorderStart;
    stop = mockRecorderStop;
    cancel = mockRecorderCancel;
  },
}));

const installedStatus: VoiceModelStatus = {
  modelId: "parakeet-tdt-0.6b-v3-int8",
  modelName: "NVIDIA Parakeet TDT 0.6B v3 (INT8)",
  installed: true,
  loaded: false,
  downloading: false,
  downloadedBytes: 670_000_000,
  totalBytes: 670_000_000,
  sizeOnDiskBytes: 670_000_000,
  modelDir: "/tmp/models",
};

describe("VoiceInputButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(backend, "backendListen").mockResolvedValue(() => {});
    mockRecorderStart.mockResolvedValue(undefined);
    mockRecorderStop.mockReturnValue({
      pcm16: new Int16Array(3200),
      base64: "AAAA",
      sampleRate: 16000,
      durationMs: 200,
    });
  });

  it("downloads the model on demand on first click, then starts recording and transcribes", async () => {
    vi.spyOn(api, "getVoiceStatus").mockResolvedValue({
      ...installedStatus,
      installed: false,
      downloadedBytes: 0,
      sizeOnDiskBytes: 0,
    });
    const downloadSpy = vi
      .spyOn(api, "downloadVoiceModel")
      .mockResolvedValue(installedStatus);
    const transcribeSpy = vi
      .spyOn(api, "transcribeVoiceAudio")
      .mockResolvedValue({ text: "Hello Helix", durationMs: 120 });

    const onTranscript = vi.fn();
    render(<VoiceInputButton onTranscript={onTranscript} />);

    fireEvent.click(screen.getByRole("button", { name: "Voice input" }));

    await waitFor(() => {
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Stop recording" }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));

    await waitFor(() => {
      expect(transcribeSpy).toHaveBeenCalledWith("AAAA", 16000);
      expect(onTranscript).toHaveBeenCalledWith("Hello Helix");
    });
  });

  it("skips download when model is already installed", async () => {
    vi.spyOn(api, "getVoiceStatus").mockResolvedValue(installedStatus);
    const downloadSpy = vi
      .spyOn(api, "downloadVoiceModel")
      .mockResolvedValue(installedStatus);

    render(<VoiceInputButton onTranscript={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Voice input" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Stop recording" }),
      ).toBeInTheDocument();
    });
    expect(downloadSpy).not.toHaveBeenCalled();
  });

  it("surfaces errors via onNotice when download fails", async () => {
    vi.spyOn(api, "getVoiceStatus").mockResolvedValue({
      ...installedStatus,
      installed: false,
      downloadedBytes: 0,
      sizeOnDiskBytes: 0,
    });
    vi.spyOn(api, "downloadVoiceModel").mockRejectedValue(
      new Error("network offline"),
    );

    const onNotice = vi.fn();
    render(<VoiceInputButton onTranscript={vi.fn()} onNotice={onNotice} />);

    fireEvent.click(screen.getByRole("button", { name: "Voice input" }));

    await waitFor(() => {
      expect(onNotice).toHaveBeenCalledWith({
        kind: "error",
        text: "Failed to download voice model: network offline",
      });
    });
  });
});
