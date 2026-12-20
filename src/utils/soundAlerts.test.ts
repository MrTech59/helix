import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SOUND_ALERT_COOLDOWN_MS,
  playSoundAlert,
  resetSoundAlertState,
  type SoundAlertEvent,
  type SoundAlertPreset,
} from "./soundAlerts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockGain {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
}

function createMockAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const resume = vi.fn(() => Promise.resolve());
  const destination = { id: "mock-destination" };

  const ctx = {
    state,
    currentTime: 10,
    destination,
    resume,
    createOscillator: vi.fn(() => {
      const osc: MockOscillator = {
        type: "sine",
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => {
      const gain: MockGain = {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      gains.push(gain);
      return gain;
    }),
  };

  return { ctx, oscillators, gains, resume, destination };
}

describe("soundAlerts", () => {
  const originalAudioContext = window.AudioContext;
  const originalWebkitAudioContext = (
    window as Window & { webkitAudioContext?: unknown }
  ).webkitAudioContext;

  beforeEach(() => {
    resetSoundAlertState();
  });

  afterEach(() => {
    resetSoundAlertState();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
    Object.defineProperty(window, "webkitAudioContext", {
      configurable: true,
      writable: true,
      value: originalWebkitAudioContext,
    });
  });

  it("safely no-ops when AudioContext is unavailable", () => {
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, "webkitAudioContext", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    expect(() =>
      playSoundAlert("finished", { preset: "soft-chime", volume: 0.5 }),
    ).not.toThrow();
    expect(
      playSoundAlert("finished", { preset: "soft-chime", volume: 0.5 }),
    ).toBe(false);
  });

  it("synthesizes distinct tones across all 3 presets and 3 events", () => {
    const presets: SoundAlertPreset[] = [
      "soft-chime",
      "crisp-ping",
      "subtle-pop",
    ];
    const events: SoundAlertEvent[] = ["finished", "error", "permission"];
    const signatures = new Set<string>();

    for (const preset of presets) {
      for (const event of events) {
        resetSoundAlertState();
        const mock = createMockAudioContext();
        Object.defineProperty(window, "AudioContext", {
          configurable: true,
          writable: true,
          value: vi.fn(function () {
            return mock.ctx;
          }),
        });

        const played = playSoundAlert(event, {
          preset,
          volume: 0.6,
          preview: true,
        });

        expect(played).toBe(true);
        expect(mock.oscillators.length).toBeGreaterThan(0);
        expect(mock.gains.length).toBe(mock.oscillators.length);

        for (let i = 0; i < mock.oscillators.length; i++) {
          const osc = mock.oscillators[i];
          const gain = mock.gains[i];
          expect(osc.connect).toHaveBeenCalledWith(gain);
          expect(gain.connect).toHaveBeenCalledWith(mock.destination);
          expect(osc.start).toHaveBeenCalledTimes(1);
          expect(osc.stop).toHaveBeenCalledTimes(1);
        }

        const sig = mock.oscillators
          .map((osc) => {
            const startFreq = osc.frequency.setValueAtTime.mock.calls[0]?.[0];
            const endFreq =
              osc.frequency.exponentialRampToValueAtTime.mock.calls[0]?.[0] ??
              null;
            return `${osc.type}:${startFreq}:${endFreq}`;
          })
          .join("|");
        signatures.add(sig);
      }
    }

    expect(signatures.size).toBe(presets.length * events.length);
  });

  it("scales peak gain by volume and skips playback when volume is 0", () => {
    const lowMock = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return lowMock.ctx;
      }),
    });

    expect(
      playSoundAlert("finished", { preset: "soft-chime", volume: 0 }),
    ).toBe(false);
    expect(lowMock.oscillators).toHaveLength(0);

    expect(
      playSoundAlert("finished", {
        preset: "soft-chime",
        volume: 0.25,
        preview: true,
      }),
    ).toBe(true);
    const lowPeak = lowMock.gains[0].gain.linearRampToValueAtTime.mock.calls[0][0];

    resetSoundAlertState();
    const highMock = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return highMock.ctx;
      }),
    });

    expect(
      playSoundAlert("finished", {
        preset: "soft-chime",
        volume: 1.0,
        preview: true,
      }),
    ).toBe(true);
    const highPeak =
      highMock.gains[0].gain.linearRampToValueAtTime.mock.calls[0][0];

    expect(highPeak).toBeCloseTo(lowPeak * 4, 5);
  });

  it("throttles rapid non-preview alerts within cooldown and allows after cooldown", () => {
    const mock = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return mock.ctx;
      }),
    });

    expect(
      playSoundAlert("finished", {
        preset: "crisp-ping",
        volume: 0.5,
        now: 1000,
      }),
    ).toBe(true);
    const firstOscCount = mock.oscillators.length;

    // Within cooldown window -> suppressed
    expect(
      playSoundAlert("error", {
        preset: "crisp-ping",
        volume: 0.5,
        now: 1000 + SOUND_ALERT_COOLDOWN_MS - 1,
      }),
    ).toBe(false);
    expect(mock.oscillators.length).toBe(firstOscCount);

    // At/after cooldown window -> plays again
    expect(
      playSoundAlert("permission", {
        preset: "crisp-ping",
        volume: 0.5,
        now: 1000 + SOUND_ALERT_COOLDOWN_MS,
      }),
    ).toBe(true);
    expect(mock.oscillators.length).toBeGreaterThan(firstOscCount);
  });

  it("bypasses cooldown for preview calls without suppressing real alerts", () => {
    const mock = createMockAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return mock.ctx;
      }),
    });

    // Preview right before a real alert should not block the real alert
    expect(
      playSoundAlert("finished", {
        preset: "soft-chime",
        volume: 0.5,
        preview: true,
        now: 2000,
      }),
    ).toBe(true);

    expect(
      playSoundAlert("finished", {
        preset: "soft-chime",
        volume: 0.5,
        now: 2050,
      }),
    ).toBe(true);

    // Preview immediately after a real alert still plays
    expect(
      playSoundAlert("error", {
        preset: "soft-chime",
        volume: 0.5,
        preview: true,
        now: 2100,
      }),
    ).toBe(true);
  });

  it("resumes a suspended AudioContext and supports webkitAudioContext fallback", () => {
    const mock = createMockAudioContext("suspended");
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, "webkitAudioContext", {
      configurable: true,
      writable: true,
      value: vi.fn(function () {
        return mock.ctx;
      }),
    });

    const played = playSoundAlert("finished", {
      preset: "subtle-pop",
      volume: 0.5,
      preview: true,
    });
    expect(played).toBe(true);
    expect(mock.resume).toHaveBeenCalledTimes(1);
  });
});
