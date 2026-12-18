import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeRmsLevel,
  concatInt16Arrays,
  encodePcm16ToBase64,
  getMicrophonePermissionState,
  getPreferredMicrophoneId,
  listMicrophoneDevices,
  resampleTo16kPcm16,
  setPreferredMicrophoneId,
  VOICE_MICROPHONE_CHANGED_EVENT,
} from "./voiceRecorder";

describe("voiceRecorder helpers", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("resamples 48kHz audio down to 16kHz PCM16", () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) {
      input[i] = 0.5;
    }
    const resampled = resampleTo16kPcm16(input, 48_000, 16_000);
    expect(resampled.length).toBe(160);
    expect(resampled[0]).toBeGreaterThan(16_000);
    expect(resampled[0]).toBeLessThan(16_500);
  });

  it("clamps out-of-range samples when quantizing at native 16kHz", () => {
    const input = new Float32Array([-1.5, 0, 1.5]);
    const pcm = resampleTo16kPcm16(input, 16_000, 16_000);
    expect(Array.from(pcm)).toEqual([-32768, 0, 32767]);
  });

  it("concatenates Int16 chunks and encodes to base64", () => {
    const merged = concatInt16Arrays([
      new Int16Array([0, 1]),
      new Int16Array([-1, 32767]),
    ]);
    expect(Array.from(merged)).toEqual([0, 1, -1, 32767]);

    const b64 = encodePcm16ToBase64(merged);
    const decoded = atob(b64);
    expect(decoded.length).toBe(8);
  });

  it("computes normalized RMS levels in [0, 1]", () => {
    expect(computeRmsLevel(new Float32Array(0))).toBe(0);
    expect(computeRmsLevel(new Float32Array([0, 0, 0]))).toBe(0);
    const loud = computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]));
    expect(loud).toBeGreaterThan(0.5);
    expect(loud).toBeLessThanOrEqual(1);
  });

  it("persists preferred microphone device id and notifies listeners", () => {
    const listener = vi.fn();
    window.addEventListener(VOICE_MICROPHONE_CHANGED_EVENT, listener);

    expect(getPreferredMicrophoneId()).toBe("");
    setPreferredMicrophoneId("usb-mic-1");
    expect(getPreferredMicrophoneId()).toBe("usb-mic-1");
    expect(listener).toHaveBeenCalledTimes(1);

    setPreferredMicrophoneId("default");
    expect(getPreferredMicrophoneId()).toBe("");
    window.removeEventListener(VOICE_MICROPHONE_CHANGED_EVENT, listener);
  });

  it("enumerates audioinput devices skipping virtual default/communications entries", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: "audioinput", deviceId: "default", label: "Default - USB Mic" },
          { kind: "audioinput", deviceId: "communications", label: "Communications" },
          { kind: "audioinput", deviceId: "mic-1", label: "Blue Yeti USB" },
          { kind: "audioinput", deviceId: "mic-2", label: "" },
          { kind: "audiooutput", deviceId: "spk-1", label: "Speakers" },
        ]),
      },
    });

    const devices = await listMicrophoneDevices();
    expect(devices).toEqual([
      { deviceId: "mic-1", label: "Blue Yeti USB", isDefault: false },
      { deviceId: "mic-2", label: "Microphone 1", isDefault: false },
    ]);
  });

  it("queries microphone permission state with safe fallback", async () => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue({ state: "denied" }),
      },
    });
    expect(await getMicrophonePermissionState()).toBe("denied");
  });
});
