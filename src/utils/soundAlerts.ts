import type { SoundAlertPreset } from "../settings";

export type { SoundAlertPreset };

export type SoundAlertEvent = "finished" | "error" | "permission";

export interface PlaySoundAlertOptions {
  preset?: SoundAlertPreset;
  volume?: number;
  preview?: boolean;
  /** Optional timestamp override (ms) for deterministic testing. */
  now?: number;
}

export const SOUND_ALERT_COOLDOWN_MS = 800;

interface ToneStep {
  waveform: OscillatorType;
  startFreq: number;
  endFreq?: number;
  delaySec: number;
  durationSec: number;
  attackSec: number;
  gainScale: number;
}

const PRESET_PATTERNS: Record<
  SoundAlertPreset,
  Record<SoundAlertEvent, readonly ToneStep[]>
> = {
  "soft-chime": {
    finished: [
      {
        waveform: "sine",
        startFreq: 523.25, // C5
        delaySec: 0,
        durationSec: 0.24,
        attackSec: 0.015,
        gainScale: 0.22,
      },
      {
        waveform: "sine",
        startFreq: 783.99, // G5
        delaySec: 0.11,
        durationSec: 0.34,
        attackSec: 0.015,
        gainScale: 0.24,
      },
    ],
    error: [
      {
        waveform: "triangle",
        startFreq: 311.13, // D#4
        delaySec: 0,
        durationSec: 0.2,
        attackSec: 0.012,
        gainScale: 0.22,
      },
      {
        waveform: "triangle",
        startFreq: 233.08, // A#3
        delaySec: 0.13,
        durationSec: 0.3,
        attackSec: 0.012,
        gainScale: 0.24,
      },
    ],
    permission: [
      {
        waveform: "sine",
        startFreq: 587.33, // D5
        delaySec: 0,
        durationSec: 0.18,
        attackSec: 0.012,
        gainScale: 0.2,
      },
      {
        waveform: "sine",
        startFreq: 880.0, // A5
        delaySec: 0.12,
        durationSec: 0.24,
        attackSec: 0.012,
        gainScale: 0.22,
      },
    ],
  },
  "crisp-ping": {
    finished: [
      {
        waveform: "sine",
        startFreq: 783.99, // G5
        delaySec: 0,
        durationSec: 0.14,
        attackSec: 0.005,
        gainScale: 0.24,
      },
      {
        waveform: "sine",
        startFreq: 1046.5, // C6
        delaySec: 0.08,
        durationSec: 0.22,
        attackSec: 0.005,
        gainScale: 0.26,
      },
    ],
    error: [
      {
        waveform: "sawtooth",
        startFreq: 349.23, // F4
        delaySec: 0,
        durationSec: 0.12,
        attackSec: 0.006,
        gainScale: 0.14,
      },
      {
        waveform: "sawtooth",
        startFreq: 261.63, // C4
        delaySec: 0.11,
        durationSec: 0.2,
        attackSec: 0.006,
        gainScale: 0.16,
      },
    ],
    permission: [
      {
        waveform: "triangle",
        startFreq: 880.0, // A5
        delaySec: 0,
        durationSec: 0.11,
        attackSec: 0.005,
        gainScale: 0.22,
      },
      {
        waveform: "triangle",
        startFreq: 987.77, // B5
        delaySec: 0.1,
        durationSec: 0.15,
        attackSec: 0.005,
        gainScale: 0.22,
      },
    ],
  },
  "subtle-pop": {
    finished: [
      {
        waveform: "sine",
        startFreq: 420,
        endFreq: 680,
        delaySec: 0,
        durationSec: 0.1,
        attackSec: 0.006,
        gainScale: 0.22,
      },
    ],
    error: [
      {
        waveform: "triangle",
        startFreq: 300,
        endFreq: 160,
        delaySec: 0,
        durationSec: 0.14,
        attackSec: 0.006,
        gainScale: 0.22,
      },
    ],
    permission: [
      {
        waveform: "sine",
        startFreq: 500,
        endFreq: 640,
        delaySec: 0,
        durationSec: 0.075,
        attackSec: 0.005,
        gainScale: 0.18,
      },
      {
        waveform: "sine",
        startFreq: 560,
        endFreq: 720,
        delaySec: 0.095,
        durationSec: 0.085,
        attackSec: 0.005,
        gainScale: 0.2,
      },
    ],
  },
};

type AudioContextConstructor = new () => AudioContext;

let cachedAudioContext: AudioContext | null = null;
let lastAlertPlayedAt: number | null = null;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (cachedAudioContext && cachedAudioContext.state !== "closed") {
    return cachedAudioContext;
  }
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    cachedAudioContext = new Ctor();
    return cachedAudioContext;
  } catch {
    return null;
  }
}

function clampVolume(volume: number | undefined): number {
  if (typeof volume !== "number" || !Number.isFinite(volume)) {
    return 0.5;
  }
  return Math.min(1, Math.max(0, volume));
}

function resolvePreset(preset: SoundAlertPreset | undefined): SoundAlertPreset {
  if (preset && preset in PRESET_PATTERNS) {
    return preset;
  }
  return "crisp-ping";
}

function scheduleToneStep(
  ctx: AudioContext,
  step: ToneStep,
  baseTime: number,
  volume: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  const startTime = baseTime + step.delaySec;
  const endTime = startTime + step.durationSec;
  const peakGain = Math.max(0.0001, step.gainScale * volume);
  const attackEnd = Math.min(endTime, startTime + step.attackSec);

  osc.type = step.waveform;
  osc.frequency.setValueAtTime(step.startFreq, startTime);
  if (typeof step.endFreq === "number" && step.endFreq > 0) {
    osc.frequency.exponentialRampToValueAtTime(step.endFreq, endTime);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, attackEnd);
  gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(endTime + 0.01);
}

/**
 * Synthesizes and plays a short Web Audio alert tone for session events.
 *
 * Non-preview calls are throttled by `SOUND_ALERT_COOLDOWN_MS` so simultaneous
 * session completions do not stack noisily. Preview calls bypass the cooldown
 * and do not affect the cooldown window for real alerts.
 *
 * Returns `true` if the alert was scheduled, or `false` if skipped/unavailable.
 */
export function playSoundAlert(
  event: SoundAlertEvent,
  options: PlaySoundAlertOptions = {},
): boolean {
  const volume = clampVolume(options.volume);
  if (volume <= 0) {
    return false;
  }

  const now = typeof options.now === "number" ? options.now : Date.now();
  const isPreview = Boolean(options.preview);

  if (
    !isPreview &&
    lastAlertPlayedAt !== null &&
    now - lastAlertPlayedAt < SOUND_ALERT_COOLDOWN_MS
  ) {
    return false;
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) {
    return false;
  }

  const preset = resolvePreset(options.preset);
  const pattern = PRESET_PATTERNS[preset][event];
  if (!pattern || pattern.length === 0) {
    return false;
  }

  try {
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void Promise.resolve(ctx.resume()).catch(() => {
        // Ignore autoplay restriction errors
      });
    }

    const baseTime = ctx.currentTime;
    for (const step of pattern) {
      scheduleToneStep(ctx, step, baseTime, volume);
    }

    if (!isPreview) {
      lastAlertPlayedAt = now;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resets cached AudioContext and cooldown state. Intended for unit tests.
 */
export function resetSoundAlertState(): void {
  cachedAudioContext = null;
  lastAlertPlayedAt = null;
}
