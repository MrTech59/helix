/**
 * Procedural 120 BPM Electronic Soundtrack & Frame-Accurate SFX Synthesizer
 * for the Helix ACP Harness Promo Video.
 *
 * Output: `promo/public/audio/soundtrack.wav`
 * Specs : 44.1 kHz · 16-bit signed PCM · Stereo WAV · 68.00s exact (2,040 frames @ 30 FPS)
 *
 * Timing Contract (matches `promo/src/design/tokens.ts`):
 *   - BPM = 120 (0.50s / beat = 15 frames; 2.00s / bar = 60 frames)
 *   - Act 1 (Agitate):        0.0s – 12.0s  (0–360f)   — Tension sub, glitch ticks, riser, snare roll, hard silence 11.5s–12.0s
 *   - Act 2 (Reveal):        12.0s – 18.0s  (360–540f) — Bass drop impact @ 12.0s, 4-on-the-floor groove + chords + arp
 *   - Act 3 (Agent Hub):     18.0s – 28.0s  (540–840f) — Full groove + preset UI pops
 *   - Act 4 (Local Voice):   28.0s – 36.0s  (840–1080f)— Mic activation chime @ 28.0s, filtered breathing groove + build
 *   - Act 5 (Themes & AI):   36.0s – 48.0s  (1080–1440f)— High-energy sparkle groove, theme whooshes, AI sparkle sweep @ 44–46s
 *   - Act 6 (Teamwork DAG):  48.0s – 58.0s  (1440–1740f)— Peak cyber-anthem groove + stereo DAG completion pings
 *   - Act 7 (Bento & Outro): 58.0s – 68.0s  (1740–2040f)— Heroic climax -> final hit @ 64.0s -> resonant outro tail to 68.0s
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../public/audio/soundtrack.wav");

// ---------------------------------------------------------------------------
// Core Timing & Format Constants
// ---------------------------------------------------------------------------

const SAMPLE_RATE = 44100;
const NUM_CHANNELS = 2;
const BITS_PER_SAMPLE = 16;

const FPS = 30;
const BPM = 120;
const BEAT_SEC = 60 / BPM; // 0.500s
const BAR_SEC = BEAT_SEC * 4; // 2.000s
const SIXTEENTH_SEC = BEAT_SEC / 4; // 0.125s
const TOTAL_FRAMES = 2040;
const TOTAL_SECONDS = TOTAL_FRAMES / FPS; // 68.0s
const TOTAL_SAMPLES = Math.round(TOTAL_SECONDS * SAMPLE_RATE); // 2,998,800

const SILENCE_START_SEC = 11.5; // frame 345
const SILENCE_END_SEC = 12.0; // frame 360
const DROP_SEC = 12.0; // frame 360
const OUTRO_HIT_SEC = 64.0; // frame 1920

const TWO_PI = Math.PI * 2;

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) — Zero Math.random()
// ---------------------------------------------------------------------------

function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Musical Pitch Utilities (D Minor / Dorian Cyber-Electronic)
// ---------------------------------------------------------------------------

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// MIDI note constants
const N = {
  D1: 26, F1: 29, G1: 31, A1: 33, Bb1: 34, C2: 36,
  D2: 38, E2: 40, F2: 41, G2: 43, A2: 45, Bb2: 46, C3: 48,
  D3: 50, E3: 52, F3: 53, G3: 55, A3: 57, Bb3: 58, C4: 60,
  D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, Bb4: 70, C5: 72,
  D5: 74, E5: 76, F5: 77, G5: 79, A5: 81, Bb5: 82, C6: 84,
  D6: 86, E6: 88, F6: 89, G6: 91, A6: 93, C7: 96, D7: 98,
};

/**
 * Chord progression mapped by bar index (each bar = 2.0s).
 * Root lands cleanly on Dm9 at every major Act boundary:
 *   Bar 6  (12.0s Act 2): Dm9
 *   Bar 9  (18.0s Act 3): Dm9
 *   Bar 14 (28.0s Act 4): Dm9
 *   Bar 18 (36.0s Act 5): Dm9
 *   Bar 24 (48.0s Act 6): Dm9
 *   Bar 29 (58.0s Act 7): Dm9
 *   Bar 32 (64.0s Outro): Dm9
 */
const CHORDS = {
  Dm9: {
    bass: N.D2,
    pad: [N.D3, N.A3, N.C4, N.E4, N.F4],
    arp: [N.D4, N.F4, N.A4, N.C5, N.E5, N.D5, N.A4, N.F4],
  },
  BbMaj7: {
    bass: N.Bb1,
    pad: [N.Bb2, N.F3, N.A3, N.C4, N.D4],
    arp: [N.Bb3, N.D4, N.F4, N.A4, N.D5, N.C5, N.A4, N.F4],
  },
  Fadd9: {
    bass: N.F1,
    pad: [N.F2, N.C3, N.G3, N.A3, N.C4],
    arp: [N.F4, N.A4, N.C5, N.G5, N.F5, N.C5, N.A4, N.G4],
  },
  C69: {
    bass: N.C2,
    pad: [N.C3, N.G3, N.A3, N.D4, N.E4],
    arp: [N.C4, N.E4, N.G4, N.A4, N.D5, N.C5, N.G4, N.E4],
  },
  Gm9: {
    bass: N.G1,
    pad: [N.G2, N.D3, N.F3, N.A3, N.Bb3],
    arp: [N.G4, N.Bb4, N.D5, N.F5, N.A5, N.F5, N.D5, N.Bb4],
  },
  Am7: {
    bass: N.A1,
    pad: [N.A2, N.E3, N.G3, N.C4, N.E4],
    arp: [N.A4, N.C5, N.E5, N.G5, N.E5, N.C5, N.A4, N.G4],
  },
};

function getChordForBar(barIndex) {
  if (barIndex < 6) return CHORDS.Dm9;
  // Act 2 (Bars 6-8: 3 bars)
  if (barIndex === 6) return CHORDS.Dm9;
  if (barIndex === 7) return CHORDS.BbMaj7;
  if (barIndex === 8) return CHORDS.C69;
  // Act 3 (Bars 9-13: 5 bars)
  if (barIndex === 9) return CHORDS.Dm9;
  if (barIndex === 10) return CHORDS.BbMaj7;
  if (barIndex === 11) return CHORDS.Fadd9;
  if (barIndex === 12) return CHORDS.C69;
  if (barIndex === 13) return CHORDS.Am7;
  // Act 4 (Bars 14-17: 4 bars)
  if (barIndex === 14) return CHORDS.Dm9;
  if (barIndex === 15) return CHORDS.Gm9;
  if (barIndex === 16) return CHORDS.BbMaj7;
  if (barIndex === 17) return CHORDS.C69;
  // Act 5 (Bars 18-23: 6 bars)
  if (barIndex === 18) return CHORDS.Dm9;
  if (barIndex === 19) return CHORDS.BbMaj7;
  if (barIndex === 20) return CHORDS.Fadd9;
  if (barIndex === 21) return CHORDS.C69;
  if (barIndex === 22) return CHORDS.BbMaj7;
  if (barIndex === 23) return CHORDS.C69;
  // Act 6 (Bars 24-28: 5 bars)
  if (barIndex === 24) return CHORDS.Dm9;
  if (barIndex === 25) return CHORDS.BbMaj7;
  if (barIndex === 26) return CHORDS.Fadd9;
  if (barIndex === 27) return CHORDS.Gm9;
  if (barIndex === 28) return CHORDS.C69;
  // Act 7 (Bars 29-33: 5 bars)
  if (barIndex === 29) return CHORDS.Dm9;
  if (barIndex === 30) return CHORDS.BbMaj7;
  if (barIndex === 31) return CHORDS.C69;
  return CHORDS.Dm9; // Bars 32-33: Final hit & resonant outro
}

// ---------------------------------------------------------------------------
// DSP Primitives & Oscillators
// ---------------------------------------------------------------------------

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function softClip(x, drive = 1.0) {
  return Math.tanh(x * drive) / Math.tanh(drive);
}

/** PolyBLEP anti-aliasing residual for saw/square oscillators. */
function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function blepSaw(phase, dt) {
  let v = 2 * phase - 1;
  v -= polyBlep(phase, dt);
  return v;
}

/** State-variable 2-pole filter (Chamberlin SVF) with stability clamping. */
class SVF {
  constructor() {
    this.low = 0;
    this.band = 0;
  }
  process(input, cutoffHz, q = 0.707) {
    const fc = clamp(cutoffHz, 25, SAMPLE_RATE * 0.42);
    const f = 2 * Math.sin((Math.PI * fc) / SAMPLE_RATE);
    const damp = clamp(1 / Math.max(0.5, q), 0.12, 2.0);
    const high = input - this.low - damp * this.band;
    this.band += f * high;
    this.low += f * this.band;
    return { low: this.low, band: this.band, high };
  }
}

/** Mix a stereo sample into a pair of Float32Arrays with pan (-1..+1). */
function addStereo(bufL, bufR, idx, monoSample, pan = 0) {
  if (idx < 0 || idx >= TOTAL_SAMPLES) return;
  const angle = (clamp(pan, -1, 1) + 1) * (Math.PI / 4);
  bufL[idx] += monoSample * Math.cos(angle);
  bufR[idx] += monoSample * Math.sin(angle);
}

/** Sidechain ducking envelope locked to every 0.5s kick beat (12.0s–64.0s). */
function getSidechainGain(t, depth = 0.78) {
  if (t < DROP_SEC || t >= OUTRO_HIT_SEC + 0.45) return 1.0;
  const beatPos = ((t - DROP_SEC) % BEAT_SEC + BEAT_SEC) % BEAT_SEC;
  // Fast 4ms attack dip, smooth exponential release over ~160ms
  if (beatPos < 0.004) {
    const frac = beatPos / 0.004;
    return 1.0 - depth * frac;
  }
  return 1.0 - depth * Math.exp(-(beatPos - 0.004) * 11.5);
}

// ---------------------------------------------------------------------------
// Drum & Percussion Synthesizers
// ---------------------------------------------------------------------------

function synthKick(bufL, bufR, startSec, gain = 0.92, punch = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.42;
  const len = Math.round(dur * SAMPLE_RATE);
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    // Punchy club kick pitch sweep: 165 Hz -> 46 Hz
    const freq = 46 + 119 * Math.exp(-t * 36) + 45 * Math.exp(-t * 140);
    phase += (TWO_PI * freq) / SAMPLE_RATE;

    // Body envelope
    const env = Math.min(1, t / 0.002) * Math.exp(-t * 8.2);
    const body = Math.sin(phase) * env;

    // Crisp transient click
    const click =
      Math.sin(TWO_PI * 1950 * t) * Math.exp(-t * 280) * 0.28 * punch;

    // Warm saturation for club punch
    const sample = softClip((body + click) * 1.45, 1.35) * gain;
    bufL[idx] += sample;
    bufR[idx] += sample;
  }
}

function synthClapSnare(bufL, bufR, startSec, rng, gain = 0.56, bright = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.26;
  const len = Math.round(dur * SAMPLE_RATE);
  const bpL = new SVF();
  const bpR = new SVF();
  const hp = new SVF();
  let tonePhase = 0;

  // 3 micro-flam clap bursts + main tail
  const flams = [0.0, 0.011, 0.021];

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    // Snare tonal body (195 Hz -> 145 Hz)
    const toneFreq = 145 + 65 * Math.exp(-t * 45);
    tonePhase += (TWO_PI * toneFreq) / SAMPLE_RATE;
    const tone = Math.sin(tonePhase) * Math.exp(-t * 24) * 0.42;

    // Layered stereo noise clap envelope
    let clapEnv = Math.exp(-Math.max(0, t - 0.018) * 18) * 0.85;
    for (const f of flams) {
      if (t >= f && t < f + 0.014) {
        clapEnv += Math.exp(-(t - f) * 140) * 0.55;
      }
    }

    const nL = rng() * 2 - 1;
    const nR = rng() * 2 - 1;
    const fL = bpL.process(nL, 1650 * bright, 1.1).band;
    const fR = bpR.process(nR, 1750 * bright, 1.1).band;
    const air = hp.process((nL + nR) * 0.5, 4200, 0.7).high * Math.exp(-t * 28) * 0.35;

    bufL[idx] += (tone + fL * clapEnv * 0.9 + air) * gain;
    bufR[idx] += (tone + fR * clapEnv * 0.9 + air) * gain;
  }
}

function synthRollSnare(bufL, bufR, startSec, rng, gain = 0.45, pitchMult = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.14;
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    const freq = (175 + 90 * Math.exp(-t * 55)) * pitchMult;
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const tone = Math.sin(phase) * Math.exp(-t * 32) * 0.5;
    const noise = bp.process(rng() * 2 - 1, 2200 * pitchMult, 1.0).band * Math.exp(-t * 26) * 0.85;
    const s = (tone + noise) * gain;
    addStereo(bufL, bufR, idx, s, (rng() - 0.5) * 0.25);
  }
}

function synthHiHat(bufL, bufR, startSec, rng, { gain = 0.22, open = false, pan = 0.15 } = {}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = open ? 0.24 : 0.055;
  const len = Math.round(dur * SAMPLE_RATE);
  const hp = new SVF();
  const bp = new SVF();

  // Metallic square-wave ratios (TR-808 style shimmer)
  const ratios = [312, 468, 621, 845, 1120, 1490];
  const decay = open ? 11.5 : 58.0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    let metal = 0;
    for (let r = 0; r < ratios.length; r++) {
      metal += Math.sin(TWO_PI * ratios[r] * 4.2 * t) > 0 ? 1 : -1;
    }
    metal *= 0.09;
    const white = (rng() * 2 - 1) * 0.65;
    const raw = metal + white;
    const filtered =
      hp.process(raw, 7200, 0.8).high * 0.75 +
      bp.process(raw, 10200, 1.4).band * 0.45;

    const env = Math.min(1, t / 0.0015) * Math.exp(-t * decay);
    addStereo(bufL, bufR, idx, filtered * env * gain, pan);
  }
}

function synthCrash(bufL, bufR, startSec, rng, gain = 0.34, dur = 1.9) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(dur * SAMPLE_RATE);
  const hpL = new SVF();
  const hpR = new SVF();

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    const env = Math.min(1, t / 0.006) * Math.exp(-t * 2.1);
    const shimmer =
      (Math.sin(TWO_PI * 3420 * t) +
        Math.sin(TWO_PI * 4890 * t) +
        Math.sin(TWO_PI * 6310 * t)) *
      0.12;
    const l = hpL.process((rng() * 2 - 1) + shimmer, 4200, 0.7).high;
    const r = hpR.process((rng() * 2 - 1) - shimmer, 4400, 0.7).high;

    bufL[idx] += l * env * gain;
    bufR[idx] += r * env * gain;
  }
}

// ---------------------------------------------------------------------------
// Act 1: Tension Bed, Glitch Ticks, Riser & Accelerating Snare Roll
// ---------------------------------------------------------------------------

function renderAct1Tension(bufL, bufR, rng) {
  const endIdx = Math.round(SILENCE_START_SEC * SAMPLE_RATE);
  const svfSub = new SVF();
  const svfPadL = new SVF();
  const svfPadR = new SVF();
  const svfRiser = new SVF();

  let phaseSub = 0;
  let phaseSawA = 0;
  let phaseSawB = 0;
  let phaseRiser = 0;

  const baseFreq = midiToFreq(N.D1); // 36.71 Hz
  const oscFreq = midiToFreq(N.D2); // 73.42 Hz

  for (let i = 0; i < endIdx; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / SILENCE_START_SEC; // 0 -> 1

    // Smooth fade-in over first 0.25s, micro-fade-out at 11.49s
    const fadeIn = Math.min(1, t / 0.25);
    const fadeOut = t > 11.48 ? Math.max(0, (SILENCE_START_SEC - t) / 0.02) : 1.0;
    const env = fadeIn * fadeOut;

    // 120 BPM ominous heartbeat pulse
    const beatPos = t % BEAT_SEC;
    const pulse = 0.55 + 0.45 * Math.exp(-beatPos * 7.0);

    // Deep sub drone + detuned tension saw
    phaseSub += (TWO_PI * baseFreq) / SAMPLE_RATE;
    const dtA = (oscFreq * 0.996) / SAMPLE_RATE;
    const dtB = (oscFreq * 1.004) / SAMPLE_RATE;
    phaseSawA = (phaseSawA + dtA) % 1;
    phaseSawB = (phaseSawB + dtB) % 1;

    const sawMix = (blepSaw(phaseSawA, dtA) + blepSaw(phaseSawB, dtB)) * 0.5;
    const cutoff = 110 + 480 * Math.pow(progress, 2.2) * pulse;
    const bass =
      Math.sin(phaseSub) * 0.36 +
      svfSub.process(sawMix, cutoff, 1.6).low * 0.28 * pulse;

    // Eerie dark fifth / minor second tension pad (D3 + A3 + Eb4 slowly rising)
    const padL =
      (Math.sin(TWO_PI * midiToFreq(N.D3) * t) * 0.35 +
        Math.sin(TWO_PI * midiToFreq(N.A3) * 1.002 * t) * 0.25 +
        Math.sin(TWO_PI * midiToFreq(N.E4 - 1) * t) * 0.14 * progress);
    const padR =
      (Math.sin(TWO_PI * midiToFreq(N.D3) * 0.998 * t) * 0.35 +
        Math.sin(TWO_PI * midiToFreq(N.A3) * t) * 0.25 +
        Math.sin(TWO_PI * midiToFreq(N.F4) * t) * 0.14 * progress);

    const pL = svfPadL.process(padL, 420 + 1600 * progress * progress, 0.9).low * 0.18;
    const pR = svfPadR.process(padR, 420 + 1600 * progress * progress, 0.9).low * 0.18;

    // Rising filter sweep + pitch-bent saw riser (4.0s -> 11.5s)
    let riserL = 0;
    let riserR = 0;
    if (t >= 4.0) {
      const rProg = (t - 4.0) / (SILENCE_START_SEC - 4.0); // 0 -> 1
      const rGain = Math.pow(rProg, 1.8) * 0.36;
      const rFreq = 110 * Math.pow(8.5, rProg * rProg); // 110 Hz -> 935 Hz
      const rDt = rFreq / SAMPLE_RATE;
      phaseRiser = (phaseRiser + rDt) % 1;
      const rSaw = blepSaw(phaseRiser, rDt) * 0.45;
      const rNoise = (rng() * 2 - 1) * 0.75;
      const rCutoff = 320 + 6800 * Math.pow(rProg, 2.3);
      const rBand = svfRiser.process(rNoise + rSaw, rCutoff, 2.4).band;
      const pan = Math.sin(t * 5.0) * 0.35;
      riserL = rBand * rGain * (1 - pan * 0.4);
      riserR = rBand * rGain * (1 + pan * 0.4);
    }

    bufL[i] += (bass + pL + riserL) * env;
    bufR[i] += (bass + pR + riserR) * env;
  }

  // Muted heartbeat thump on beats 0..15 (0.0s..7.5s)
  for (let b = 0; b < 16; b++) {
    const gain = b % 2 === 0 ? 0.36 : 0.22;
    synthKick(bufL, bufR, b * BEAT_SEC, gain, 0.25);
  }

  // Accelerating snare roll from 8.0s to 11.5s (frames 240–345)
  const rollHits = [];
  for (let t = 8.0; t < 9.5 - 1e-4; t += 0.25) rollHits.push(t);
  for (let t = 9.5; t < 10.5 - 1e-4; t += 0.125) rollHits.push(t);
  for (let t = 10.5; t < 11.46; t += 0.0625) rollHits.push(t);

  for (const t of rollHits) {
    const prog = (t - 8.0) / 3.5;
    const gain = 0.18 + 0.44 * Math.pow(prog, 1.35);
    const pitchMult = 0.92 + 0.55 * prog;
    synthRollSnare(bufL, bufR, t, rng, gain, pitchMult);
  }

  // Glitch ticks on problem cuts across Act 1
  const glitchCues = [
    { t: 0.02, pan: -0.45, intensity: 0.75 },
    { t: 2.0, pan: 0.5, intensity: 0.85 },
    { t: 4.0, pan: -0.55, intensity: 0.9 },
    { t: 6.0, pan: 0.45, intensity: 0.95 },
    { t: 8.0, pan: -0.35, intensity: 1.0 },
    { t: 9.5, pan: 0.6, intensity: 0.9 },
    { t: 10.5, pan: -0.6, intensity: 1.0 },
  ];
  for (const cue of glitchCues) {
    synthGlitchTick(bufL, bufR, cue.t, rng, cue.intensity, cue.pan);
  }
}

// ---------------------------------------------------------------------------
// Acts 2–7: Driving 120 BPM Groove (Drums, Sidechained Bass, Arps, Pads)
// ---------------------------------------------------------------------------

function renderMainDrums(bufL, bufR, rng) {
  // Beats 24 (12.0s) through 128 (64.0s)
  for (let beat = 24; beat <= 128; beat++) {
    const t = beat * BEAT_SEC;
    const inVoiceBreakdown = t >= 28.0 && t < 32.0; // Act 4 first 2 bars breathe
    const isFinalHit = beat === 128; // 64.0s outro hit

    // Four-on-the-floor kick
    const kickGain = isFinalHit ? 0.98 : inVoiceBreakdown ? 0.72 : 0.90;
    const kickPunch = inVoiceBreakdown ? 0.65 : 1.05;
    synthKick(bufL, bufR, t, kickGain, kickPunch);

    if (isFinalHit) {
      synthCrash(bufL, bufR, t, rng, 0.36, 3.2);
      break;
    }

    // Crisp clap/snare on beats 2 & 4 (odd beat numbers)
    if (beat % 2 === 1) {
      const snareGain = inVoiceBreakdown ? 0.32 : t >= 48.0 ? 0.58 : 0.52;
      synthClapSnare(bufL, bufR, t, rng, snareGain, t >= 36.0 ? 1.12 : 1.0);
    }

    // 16th-note hi-hats
    for (let sub = 0; sub < 4; sub++) {
      const ht = t + sub * SIXTEENTH_SEC;
      const isOffbeat8th = sub === 2;
      const isOpen = isOffbeat8th && beat % 2 === 1 && !inVoiceBreakdown && t >= 18.0;
      const baseHat = inVoiceBreakdown ? 0.11 : t >= 48.0 ? 0.21 : 0.18;
      const vel = sub === 0 ? 0.45 : sub === 2 ? 1.0 : 0.58;
      const pan = sub % 2 === 0 ? -0.18 : 0.22;
      synthHiHat(bufL, bufR, ht, rng, {
        gain: baseHat * vel,
        open: isOpen,
        pan,
      });
    }

    // Subtle transition crash on major Act downbeats
    if (beat === 24 || beat === 36 || beat === 72 || beat === 96 || beat === 116) {
      synthCrash(bufL, bufR, t, rng, beat === 24 ? 0.42 : 0.26, 1.8);
    }

    // Short tasteful snare/tom fills at end of Acts 3, 4, 5, 6
    if (beat === 55 || beat === 71 || beat === 95 || beat === 115) {
      synthRollSnare(bufL, bufR, t + 0.125, rng, 0.26, 0.95);
      synthRollSnare(bufL, bufR, t + 0.25, rng, 0.34, 1.08);
      synthRollSnare(bufL, bufR, t + 0.375, rng, 0.42, 1.22);
    }
  }
}

function renderSynthBass(bufL, bufR) {
  const startIdx = Math.round(DROP_SEC * SAMPLE_RATE);
  const endIdx = TOTAL_SAMPLES;
  const svf = new SVF();

  let phaseSub = 0;
  let phaseSaw1 = 0;
  let phaseSaw2 = 0;

  // 16-step syncopated octave pattern (1 = root, 2 = octave up, 0 = short rest/ghost)
  const pattern = [1, 0, 1, 2, 1, 0, 1, 1, 1, 0, 2, 1, 1, 2, 1, 0];

  for (let i = startIdx; i < endIdx; i++) {
    const t = i / SAMPLE_RATE;
    const barIdx = Math.floor(t / BAR_SEC);
    const chord = getChordForBar(barIdx);

    // After 64.0s final hit: long resonant sub tail fading smoothly out
    if (t >= OUTRO_HIT_SEC) {
      const ot = t - OUTRO_HIT_SEC;
      const freq = midiToFreq(N.D1);
      phaseSub += (TWO_PI * freq) / SAMPLE_RATE;
      const env = Math.exp(-ot * 1.15) * Math.max(0, 1 - ot / 3.9);
      const sub = Math.sin(phaseSub) * 0.44 * env;
      bufL[i] += sub;
      bufR[i] += sub;
      continue;
    }

    const stepIdx = Math.floor(((t - DROP_SEC) % BAR_SEC) / SIXTEENTH_SEC);
    const stepPos = ((t - DROP_SEC) % SIXTEENTH_SEC) / SIXTEENTH_SEC;
    const mode = pattern[stepIdx % 16];

    const octShift = mode === 2 && t >= 18.0 ? 12 : 0;
    const rootMidi = chord.bass + octShift;
    const subFreq = midiToFreq(chord.bass - 12);
    const sawFreq = midiToFreq(rootMidi);

    phaseSub += (TWO_PI * subFreq) / SAMPLE_RATE;
    const dt1 = (sawFreq * 0.9965) / SAMPLE_RATE;
    const dt2 = (sawFreq * 1.0035) / SAMPLE_RATE;
    phaseSaw1 = (phaseSaw1 + dt1) % 1;
    phaseSaw2 = (phaseSaw2 + dt2) % 1;

    const noteEnv =
      mode === 0
        ? 0.25 * Math.exp(-stepPos * 7)
        : Math.min(1, stepPos / 0.04) * Math.exp(-stepPos * 2.2);

    const inVoiceBreakdown = t >= 28.0 && t < 32.0;
    const energy = inVoiceBreakdown ? 0.58 : t >= 48.0 ? 1.08 : 0.96;

    const saw = (blepSaw(phaseSaw1, dt1) + blepSaw(phaseSaw2, dt2)) * 0.5;
    const cutoff =
      (inVoiceBreakdown ? 360 : 620) +
      (mode === 2 ? 950 : 680) * Math.exp(-stepPos * 5.5) * energy;

    const filteredSaw = svf.process(saw, cutoff, 1.35).low;
    const sidechain = getSidechainGain(t, 0.80);

    const sample =
      softClip((Math.sin(phaseSub) * 0.46 + filteredSaw * 0.42) * noteEnv, 1.25) *
      sidechain *
      0.56 *
      energy;

    bufL[i] += sample;
    bufR[i] += sample;
  }
}

function renderChordPads(bufL, bufR) {
  const startIdx = Math.round(DROP_SEC * SAMPLE_RATE);
  const svfL = new SVF();
  const svfR = new SVF();

  // Persistent phase accumulators for 5-voice detuned chord pad
  const phasesL = new Float64Array(5);
  const phasesR = new Float64Array(5);

  for (let i = startIdx; i < TOTAL_SAMPLES; i++) {
    const t = i / SAMPLE_RATE;
    const barIdx = Math.floor(t / BAR_SEC);
    const chord = getChordForBar(barIdx);

    let sumL = 0;
    let sumR = 0;

    for (let v = 0; v < 5; v++) {
      const freq = midiToFreq(chord.pad[v]);
      const detune = (v - 2) * 0.0022;
      const dtL = (freq * (1 - detune)) / SAMPLE_RATE;
      const dtR = (freq * (1 + detune + 0.0014)) / SAMPLE_RATE;
      phasesL[v] = (phasesL[v] + dtL) % 1;
      phasesR[v] = (phasesR[v] + dtR) % 1;

      // Blend warm triangle + soft saw for lush electronic pad
      const triL = 1 - 4 * Math.abs(phasesL[v] - 0.5);
      const triR = 1 - 4 * Math.abs(phasesR[v] - 0.5);
      const sawL = blepSaw(phasesL[v], dtL);
      const sawR = blepSaw(phasesR[v], dtR);

      sumL += (triL * 0.55 + sawL * 0.45) * 0.2;
      sumR += (triR * 0.55 + sawR * 0.45) * 0.2;
    }

    // Dynamic filter breathing per Act
    let cutoff = 1450 + 550 * Math.sin(t * 0.65);
    let gain = 0.24;

    if (t >= 28.0 && t < 32.0) {
      cutoff = 900;
      gain = 0.19;
    } else if (t >= 36.0 && t < 48.0) {
      cutoff = 2100 + 600 * Math.sin(t * 1.1);
      gain = 0.27;
    } else if (t >= 48.0 && t < 64.0) {
      cutoff = 2400 + 500 * Math.sin(t * 0.8);
      gain = 0.28;
    } else if (t >= OUTRO_HIT_SEC) {
      // Resonant outro pad tail smoothly closing filter and fading to 0 at 67.9s
      const ot = t - OUTRO_HIT_SEC;
      const tailEnv = Math.exp(-ot * 0.65) * clamp((3.92 - ot) / 0.85, 0, 1);
      cutoff = 2800 * Math.exp(-ot * 0.55) + 320;
      gain = 0.34 * tailEnv;
    }

    const sidechain = t >= OUTRO_HIT_SEC ? 1.0 : getSidechainGain(t, 0.72);
    const outL = svfL.process(sumL, cutoff, 0.85).low * sidechain * gain;
    const outR = svfR.process(sumR, cutoff, 0.85).low * sidechain * gain;

    bufL[i] += outL;
    bufR[i] += outR;
  }
}

function renderArpeggios(bufL, bufR) {
  // 16th-note shimmering pluck arpeggios from 12.0s to 64.0s (plus 2 echoing reflections into outro)
  const startStep = Math.round(DROP_SEC / SIXTEENTH_SEC); // 96
  const endStep = Math.round(OUTRO_HIT_SEC / SIXTEENTH_SEC); // 512

  for (let step = startStep; step < endStep; step++) {
    const t = step * SIXTEENTH_SEC;
    const barIdx = Math.floor(t / BAR_SEC);
    const chord = getChordForBar(barIdx);

    const inVoiceBreakdown = t >= 28.0 && t < 32.0;
    const isHighSparkle = t >= 36.0;
    const isPeak = t >= 48.0;

    // Slight rhythmic breathing in Voice breakdown
    if (inVoiceBreakdown && step % 2 === 1) continue;

    const noteIdx = step % chord.arp.length;
    let midi = chord.arp[noteIdx];
    if (isHighSparkle && step % 4 === 3) midi += 12; // shimmering upper-octave pop

    const pan = ((step % 4) - 1.5) * 0.34;
    const accent = step % 4 === 0 ? 1.0 : step % 2 === 0 ? 0.82 : 0.64;
    const gain = (inVoiceBreakdown ? 0.095 : isPeak ? 0.165 : 0.14) * accent;
    const cutoff = inVoiceBreakdown ? 1800 : isHighSparkle ? 4400 : 3200;

    synthPluck(bufL, bufR, t, midiToFreq(midi), {
      gain,
      dur: 0.21,
      cutoff,
      pan,
      sidechainAware: true,
    });
  }

  // Final echoing crystalline arp reflections in the 64.0s–67.0s outro tail
  const outroNotes = [
    { t: 64.0, midi: N.D5, gain: 0.16, pan: 0.0 },
    { t: 64.375, midi: N.A5, gain: 0.13, pan: -0.45 },
    { t: 64.75, midi: N.E6, gain: 0.11, pan: 0.45 },
    { t: 65.125, midi: N.F6, gain: 0.085, pan: -0.55 },
    { t: 65.5, midi: N.A5, gain: 0.06, pan: 0.55 },
    { t: 65.875, midi: N.D6, gain: 0.04, pan: -0.35 },
  ];
  for (const n of outroNotes) {
    synthPluck(bufL, bufR, n.t, midiToFreq(n.midi), {
      gain: n.gain,
      dur: 0.85,
      cutoff: 3800,
      pan: n.pan,
      sidechainAware: false,
    });
  }
}

function synthPluck(bufL, bufR, startSec, freq, { gain = 0.15, dur = 0.22, cutoff = 3200, pan = 0, sidechainAware = true } = {}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(dur * SAMPLE_RATE);
  const svf = new SVF();
  let ph1 = 0;
  let ph2 = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const lt = i / SAMPLE_RATE;
    const gt = idx / SAMPLE_RATE;

    const dt1 = freq / SAMPLE_RATE;
    const dt2 = (freq * 1.004) / SAMPLE_RATE;
    ph1 = (ph1 + dt1) % 1;
    ph2 = (ph2 + dt2) % 1;

    const raw = (blepSaw(ph1, dt1) + Math.sin(TWO_PI * ph2)) * 0.5;
    const env = Math.min(1, lt / 0.003) * Math.exp(-lt * (dur > 0.5 ? 3.5 : 14.0));
    const fc = 420 + cutoff * Math.exp(-lt * 16.0);
    const filtered = svf.process(raw, fc, 1.25).low;

    const sc = sidechainAware ? getSidechainGain(gt, 0.55) : 1.0;
    addStereo(bufL, bufR, idx, filtered * env * gain * sc, pan);
  }
}

// ---------------------------------------------------------------------------
// Frame-Accurate SFX Cues (All 7 Acts)
// ---------------------------------------------------------------------------

function synthGlitchTick(bufL, bufR, startSec, rng, intensity = 0.9, pan = 0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.075;
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();
  let hold = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    // Sample-and-hold bitcrushed digital stutter
    if (i % 14 === 0) hold = rng() * 2 - 1;
    const fm = Math.sin(TWO_PI * (920 + 1800 * Math.sin(TWO_PI * 190 * t)) * t);
    const gate = (i % 640) < 380 ? 1.0 : 0.15;
    const env = Math.exp(-t * 48) * gate;
    const sig = bp.process(hold * 0.65 + fm * 0.35, 2900, 1.8).band;

    addStereo(bufL, bufR, idx, sig * env * 0.42 * intensity, pan);
  }
}

function synthDropImpact(bufL, bufR, startSec, rng) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 1.65;
  const len = Math.round(dur * SAMPLE_RATE);
  const hp = new SVF();
  let subPhase = 0;

  // Heroic Dm9 crystalline impact stab + sub boom
  const stabFreqs = [N.D4, N.A4, N.C5, N.E5, N.F5, N.A5].map(midiToFreq);

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    // Sub boom 135 Hz -> 34 Hz
    const subFreq = 34 + 101 * Math.exp(-t * 14);
    subPhase += (TWO_PI * subFreq) / SAMPLE_RATE;
    const sub = Math.sin(subPhase) * Math.exp(-t * 2.4) * 0.58;

    // Bright chord stab
    let stab = 0;
    for (let k = 0; k < stabFreqs.length; k++) {
      stab += Math.sin(TWO_PI * stabFreqs[k] * t) * 0.14;
    }
    const stabEnv = Math.min(1, t / 0.004) * Math.exp(-t * 5.2);

    // Wide stereo noise burst
    const air = hp.process(rng() * 2 - 1, 2400 + 3000 * Math.exp(-t * 4), 0.7).high;
    const airEnv = Math.exp(-t * 3.8) * 0.32;

    bufL[idx] += sub + stab * stabEnv + air * airEnv;
    bufR[idx] += sub + stab * stabEnv - air * airEnv * 0.85;
  }
}

function synthPresetPop(bufL, bufR, startSec, baseFreq = 580, pan = 0, gain = 0.24) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.085;
  const len = Math.round(dur * SAMPLE_RATE);
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    // Crisp upward pitch bubble pop
    const freq = baseFreq * (1 + 0.65 * (1 - Math.exp(-t * 65)));
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 44);
    const sig = (Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.2) * env * gain;
    addStereo(bufL, bufR, idx, sig, pan);
  }
}

function synthMicChime(bufL, bufR, startSec) {
  // Warm ascending two-tone glass bell (A5 -> E6)
  const tones = [
    { offset: 0.0, freq: midiToFreq(N.A5), pan: -0.25, gain: 0.24 },
    { offset: 0.11, freq: midiToFreq(N.E6), pan: 0.25, gain: 0.26 },
  ];
  for (const tone of tones) {
    const startIdx = Math.round((startSec + tone.offset) * SAMPLE_RATE);
    const dur = 0.65;
    const len = Math.round(dur * SAMPLE_RATE);
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 6.5);
      const bell =
        Math.sin(TWO_PI * tone.freq * t) * 0.72 +
        Math.sin(TWO_PI * tone.freq * 2.0 * t) * 0.2 +
        Math.sin(TWO_PI * tone.freq * 3.01 * t) * 0.08 * Math.exp(-t * 14);
      addStereo(bufL, bufR, idx, bell * env * tone.gain, tone.pan);
    }
  }
}

function synthWhoosh(bufL, bufR, startSec, rng, { dur = 0.42, panStart = -0.7, panEnd = 0.7, gain = 0.24, bright = 1.0 } = {}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const p = i / len; // 0 -> 1
    const env = Math.sin(Math.PI * p); // smooth swell & decay
    const cutoff = (380 + 3600 * Math.pow(env, 1.4)) * bright;
    const sig = bp.process(rng() * 2 - 1, cutoff, 2.1).band;
    const pan = panStart + (panEnd - panStart) * p;
    addStereo(bufL, bufR, idx, sig * env * gain, pan);
  }
}

function synthAiSparkleSweep(bufL, bufR, startSec, rng) {
  // Shimmering upward noise swell + cascading D minor pentatonic bell glissando
  synthWhoosh(bufL, bufR, startSec, rng, {
    dur: 1.35,
    panStart: -0.75,
    panEnd: 0.75,
    gain: 0.25,
    bright: 1.35,
  });

  const notes = [N.D5, N.F5, N.A5, N.C6, N.D6, N.E6, N.F6, N.A6, N.C7, N.D7];
  for (let n = 0; n < notes.length; n++) {
    const nt = startSec + 0.12 + n * 0.095;
    const freq = midiToFreq(notes[n]);
    const pan = -0.65 + (n / (notes.length - 1)) * 1.3;
    const startIdx = Math.round(nt * SAMPLE_RATE);
    const dur = 0.55;
    const len = Math.round(dur * SAMPLE_RATE);

    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 7.5);
      const chime =
        Math.sin(TWO_PI * freq * t) * 0.7 +
        Math.sin(TWO_PI * freq * 2.0 * t) * 0.22 +
        Math.sin(TWO_PI * freq * 4.0 * t) * 0.08 * Math.exp(-t * 20);
      addStereo(bufL, bufR, idx, chime * env * 0.17, pan);
    }
  }
}

function synthDagPing(bufL, bufR, startSec, midi, pan = 0, gain = 0.22) {
  const freq = midiToFreq(midi);
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const dur = 0.42;
  const len = Math.round(dur * SAMPLE_RATE);

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.0025) * Math.exp(-t * 9.5);
    const ping =
      Math.sin(TWO_PI * freq * t) * 0.78 +
      Math.sin(TWO_PI * freq * 2.0 * t) * 0.16 * Math.exp(-t * 18) +
      Math.sin(TWO_PI * freq * 3.0 * t) * 0.06 * Math.exp(-t * 28);
    addStereo(bufL, bufR, idx, ping * env * gain, pan);
  }
}

function renderAllSfx(bufL, bufR, rng) {
  // Act 2 (12.0s): Massive Bass Drop Impact
  synthDropImpact(bufL, bufR, DROP_SEC, rng);

  // Act 3 (18.0s–28.0s): Transition whoosh + Agent Preset UI pops
  synthWhoosh(bufL, bufR, 17.7, rng, { dur: 0.45, panStart: -0.6, panEnd: 0.6, gain: 0.22 });
  const presetPops = [
    { t: 19.0, freq: 520, pan: -0.45 },
    { t: 19.5, freq: 620, pan: 0.0 },
    { t: 20.0, freq: 740, pan: 0.45 },
    { t: 20.5, freq: 660, pan: -0.35 },
    { t: 21.0, freq: 820, pan: 0.35 },
    { t: 21.5, freq: 920, pan: 0.0 },
    { t: 23.0, freq: 680, pan: -0.3 },
    { t: 24.5, freq: 860, pan: 0.3 },
  ];
  for (const p of presetPops) {
    synthPresetPop(bufL, bufR, p.t, p.freq, p.pan, 0.22);
  }

  // Act 4 (28.0s–36.0s): Mic activation chime + voice pulses + transition swell
  synthMicChime(bufL, bufR, 28.0);
  synthPresetPop(bufL, bufR, 31.0, 740, -0.2, 0.16);
  synthPresetPop(bufL, bufR, 33.5, 880, 0.2, 0.18);
  synthWhoosh(bufL, bufR, 35.4, rng, { dur: 0.65, panStart: -0.65, panEnd: 0.65, gain: 0.24, bright: 1.25 });

  // Act 5 (36.0s–48.0s): Theme swap whooshes + AI Sparkle Sweep climax
  const themeSwaps = [36.0, 37.5, 39.0, 40.5, 42.0, 43.5];
  themeSwaps.forEach((t, idx) => {
    const dir = idx % 2 === 0 ? 1 : -1;
    synthWhoosh(bufL, bufR, t - 0.15, rng, {
      dur: 0.38,
      panStart: -0.6 * dir,
      panEnd: 0.6 * dir,
      gain: 0.21,
      bright: 1.15,
    });
  });
  synthAiSparkleSweep(bufL, bufR, 44.0, rng);
  synthDropImpact(bufL, bufR, 45.5, rng); // Neon glass reveal accent

  // Act 6 (48.0s–58.0s): Teamwork transition + stereo DAG node completion pings
  synthWhoosh(bufL, bufR, 47.65, rng, { dur: 0.45, panStart: 0.65, panEnd: -0.65, gain: 0.23 });
  const dagPings = [
    { t: 49.0, midi: N.D5, pan: -0.55 },
    { t: 50.0, midi: N.F5, pan: 0.5 },
    { t: 50.5, midi: N.A5, pan: -0.35 },
    { t: 51.5, midi: N.C6, pan: 0.4 },
    { t: 52.5, midi: N.D6, pan: -0.5 },
    { t: 53.0, midi: N.E6, pan: 0.55 },
    { t: 54.0, midi: N.A5, pan: -0.25 },
    { t: 55.0, midi: N.D6, pan: 0.3 },
    { t: 56.0, midi: N.F6, pan: 0.0 },
  ];
  for (const d of dagPings) {
    synthDagPing(bufL, bufR, d.t, d.midi, d.pan, 0.20);
  }
  // Task-complete harmonic triad at 56.5s
  synthDagPing(bufL, bufR, 56.5, N.D6, -0.35, 0.18);
  synthDagPing(bufL, bufR, 56.5, N.F6, 0.0, 0.18);
  synthDagPing(bufL, bufR, 56.5, N.A6, 0.35, 0.18);

  // Act 7 (58.0s–68.0s): Bento card pops + Final Heroic Hit @ 64.0s
  synthWhoosh(bufL, bufR, 57.65, rng, { dur: 0.45, panStart: -0.6, panEnd: 0.6, gain: 0.24 });
  const bentoPops = [58.5, 59.0, 59.5, 60.0, 60.5, 61.0];
  bentoPops.forEach((t, idx) => {
    synthPresetPop(bufL, bufR, t, 560 + idx * 75, (idx % 2 === 0 ? -0.35 : 0.35), 0.18);
  });
  synthDropImpact(bufL, bufR, OUTRO_HIT_SEC, rng);
}

// ---------------------------------------------------------------------------
// Stereo Ping-Pong Delay + Lush Multi-Tap Reverb Bus
// ---------------------------------------------------------------------------

function applyStereoSpace(bufL, bufR) {
  // Dotted-8th (0.375s) stereo ping-pong delay + short early-reflection shimmer
  const delayL = Math.round(0.375 * SAMPLE_RATE); // 16,538 samples
  const delayR = Math.round(0.250 * SAMPLE_RATE); // 11,025 samples
  const revTap1 = Math.round(0.037 * SAMPLE_RATE);
  const revTap2 = Math.round(0.061 * SAMPLE_RATE);
  const revTap3 = Math.round(0.089 * SAMPLE_RATE);

  const wetL = new Float32Array(TOTAL_SAMPLES);
  const wetR = new Float32Array(TOTAL_SAMPLES);
  const hpL = new SVF();
  const hpR = new SVF();

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    // Only send mids/highs (>260 Hz) to stereo delay/reverb so bass stays tight & mono
    const sendL = hpL.process(bufL[i], 260, 0.7).high;
    const sendR = hpR.process(bufR[i], 260, 0.7).high;

    const fbL = i >= delayR ? wetR[i - delayR] * 0.32 : 0;
    const fbR = i >= delayL ? wetL[i - delayL] * 0.32 : 0;

    wetL[i] = sendL * 0.22 + fbL;
    wetR[i] = sendR * 0.22 + fbR;

    const rL =
      (i >= revTap1 ? wetL[i - revTap1] * 0.22 : 0) +
      (i >= revTap2 ? wetR[i - revTap2] * 0.16 : 0) +
      (i >= revTap3 ? wetL[i - revTap3] * 0.12 : 0);
    const rR =
      (i >= revTap1 ? wetR[i - revTap1] * 0.22 : 0) +
      (i >= revTap2 ? wetL[i - revTap2] * 0.16 : 0) +
      (i >= revTap3 ? wetR[i - revTap3] * 0.12 : 0);

    bufL[i] += (wetL[i] * 0.30 + rL * 0.35);
    bufR[i] += (wetR[i] * 0.30 + rR * 0.35);
  }
}

// ---------------------------------------------------------------------------
// Mastering: Hard Pre-Drop Silence Gate, DC High-Pass, Soft Limiter & -1.0 dBFS Norm
// ---------------------------------------------------------------------------

function masterMix(bufL, bufR) {
  // 1. Enforce razor-sharp 0.5s pre-drop silence (11.500s–12.000s, frames 345–360)
  //    Applied AFTER reverb/delay so zero tail bleeds into the silence window.
  const silenceStart = Math.round(SILENCE_START_SEC * SAMPLE_RATE);
  const silenceEnd = Math.round(SILENCE_END_SEC * SAMPLE_RATE);
  const microFade = Math.round(0.008 * SAMPLE_RATE); // 8ms click-free ramp

  for (let i = silenceStart - microFade; i < silenceStart; i++) {
    if (i >= 0) {
      const g = (silenceStart - i) / microFade;
      bufL[i] *= g;
      bufR[i] *= g;
    }
  }
  for (let i = silenceStart; i < silenceEnd; i++) {
    bufL[i] = 0;
    bufR[i] = 0;
  }

  // 2. Smooth 30ms fade-out at the very end (67.97s–68.00s) for zero end-click
  const endFade = Math.round(0.04 * SAMPLE_RATE);
  for (let i = TOTAL_SAMPLES - endFade; i < TOTAL_SAMPLES; i++) {
    const g = (TOTAL_SAMPLES - 1 - i) / endFade;
    bufL[i] *= g;
    bufR[i] *= g;
  }

  // 3. Gentle DC / subsonic high-pass (26 Hz) + warm bus saturation
  const dcL = new SVF();
  const dcR = new SVF();
  let peak = 0;

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    if (i >= silenceStart && i < silenceEnd) {
      bufL[i] = 0;
      bufR[i] = 0;
      continue;
    }
    let l = dcL.process(bufL[i], 26, 0.707).high;
    let r = dcR.process(bufR[i], 26, 0.707).high;

    // Gentle mastering glue saturation
    l = Math.tanh(l * 1.15);
    r = Math.tanh(r * 1.15);

    bufL[i] = l;
    bufR[i] = r;

    const aL = Math.abs(l);
    const aR = Math.abs(r);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
  }

  // 4. Peak-normalize to -1.0 dBFS (0.89125) for commercial punch with guaranteed zero clipping
  const targetPeak = Math.pow(10, -1.0 / 20); // ~0.89125
  const normGain = peak > 1e-6 ? targetPeak / peak : 1.0;

  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    bufL[i] = clamp(bufL[i] * normGain, -0.99, 0.99);
    bufR[i] = clamp(bufR[i] * normGain, -0.99, 0.99);
  }

  return { rawPeak: peak, normGain, targetPeak };
}

// ---------------------------------------------------------------------------
// 16-bit Stereo PCM WAV Encoder
// ---------------------------------------------------------------------------

function writeWav(filePath, bufL, bufR) {
  const bytesPerSample = BITS_PER_SAMPLE / 8;
  const blockAlign = NUM_CHANNELS * bytesPerSample;
  const byteRate = SAMPLE_RATE * blockAlign;
  const dataSize = TOTAL_SAMPLES * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);

  // fmt chunk
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format = 1
  buffer.writeUInt16LE(NUM_CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(BITS_PER_SAMPLE, 34);

  // data chunk
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const sL = clamp(Math.round(bufL[i] * 32767), -32768, 32767);
    const sR = clamp(Math.round(bufR[i] * 32767), -32768, 32767);
    buffer.writeInt16LE(sL, offset);
    buffer.writeInt16LE(sR, offset + 2);
    offset += 4;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buffer);
  return buffer.length;
}

// ---------------------------------------------------------------------------
// Main Entrypoint
// ---------------------------------------------------------------------------

function main() {
  const t0 = Date.now();
  const rng = createRng(0x48454c58); // Deterministic seed ("HELX")

  const bufL = new Float32Array(TOTAL_SAMPLES);
  const bufR = new Float32Array(TOTAL_SAMPLES);

  console.log("[audio] Synthesizing 68.0s 120 BPM Helix promo soundtrack...");
  renderAct1Tension(bufL, bufR, rng);
  renderMainDrums(bufL, bufR, rng);
  renderSynthBass(bufL, bufR);
  renderChordPads(bufL, bufR);
  renderArpeggios(bufL, bufR);
  renderAllSfx(bufL, bufR, rng);
  applyStereoSpace(bufL, bufR);

  const stats = masterMix(bufL, bufR);
  const bytes = writeWav(OUT_PATH, bufL, bufR);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);

  console.log(
    `[audio] Wrote ${OUT_PATH} (${(bytes / (1024 * 1024)).toFixed(2)} MB) in ${elapsed}s`
  );
  console.log(
    `[audio] Duration: ${TOTAL_SECONDS.toFixed(2)}s (${TOTAL_SAMPLES} samples/ch @ ${SAMPLE_RATE} Hz, 16-bit stereo PCM)`
  );
  console.log(
    `[audio] Raw peak: ${stats.rawPeak.toFixed(3)}, Norm gain: ${stats.normGain.toFixed(3)}, Target peak: -1.0 dBFS`
  );
}

main();
