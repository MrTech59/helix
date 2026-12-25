/**
 * World-Class 120 BPM Electronic Soundtrack & Frame-Accurate SFX Engine (48 kHz)
 * for the Main Helix ACP Harness Promo Video (`promo/public/audio/soundtrack.wav`).
 *
 * Single Source of Truth: `promo/src/design/cues.json` (`compositions.helixPromo`)
 * Specs                 : 48.0 kHz · 16-bit TPDF-dithered PCM · Stereo WAV · 78.00s (2,340f @ 30 FPS)
 * Mastering Target      : -14.0 LUFS (+/- 1.0 LU), <= -1.0 dBTP, LRA 4.5-9.0 LU
 * External Stems        : Automatically mixes optional `promo/assets/stems/soundtrack.*`
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  SAMPLE_RATE,
  TWO_PI,
  createRng,
  midiToFreq,
  clamp,
  softClip,
  blepSaw,
  triangleWave,
  SVF,
  HadamardShimmerReverb,
  StereoPingPongDelay,
  BusCompressor,
  addStereo,
} from "./lib/dsp.mjs";
import { synthTactileClick, synthBloomHarp, synthBlissChime } from "./lib/sfx.mjs";
import { loadExternalMusicStem, mixStemWithSfxDucking } from "./lib/stems.mjs";
import { masterWithFfmpegEbuR128 } from "./lib/mastering.mjs";
import { loadCuesContract, buildBeatGrid, recordTrackCueSheet } from "./lib/cue-sheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIO_DIR = path.resolve(__dirname, "../public/audio");

// Load timing contract from promo/src/design/cues.json
const CONTRACT = loadCuesContract();
const COMP = CONTRACT.compositions.helixPromo;
const OUT_PATH = path.join(AUDIO_DIR, path.basename(COMP.audioFile));

const BPM = COMP.bpm; // 120
const BEAT_SEC = 60 / BPM; // 0.500s
const BAR_SEC = BEAT_SEC * 4; // 2.000s
const SIXTEENTH_SEC = BEAT_SEC / 4; // 0.125s
const TOTAL_SECONDS = COMP.durationSeconds; // 78.0s
const TOTAL_SAMPLES = Math.round(TOTAL_SECONDS * SAMPLE_RATE);

const SILENCE_START_SEC = COMP.cues.preDropSilenceStart.sec; // 11.5s
const SILENCE_END_SEC = COMP.cues.bassDrop.sec; // 12.0s
const DROP_SEC = COMP.cues.bassDrop.sec; // 12.0s
const CAPTAIN_CLICK_SEC = COMP.cues.act7ToggleClick.sec; // 60.85s
const CAPTAIN_BLISS_START_SEC = COMP.cues.act7BlissStart.sec; // 61.0s
const CAPTAIN_BLISS_END_SEC = COMP.cues.act8OutroStart.sec; // 68.0s
const OUTRO_HIT_SEC = COMP.cues.outroFinalHit.sec; // 74.0s

// MIDI note constants (D Minor / Dorian Cyber-Electronic)
const N = {
  D1: 26, F1: 29, G1: 31, A1: 33, Bb1: 34, C2: 36,
  D2: 38, E2: 40, F2: 41, G2: 43, A2: 45, Bb2: 46, C3: 48,
  D3: 50, E3: 52, F3: 53, G3: 55, A3: 57, Bb3: 58, C4: 60,
  D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, Bb4: 70, C5: 72,
  D5: 74, E5: 76, F5: 77, G5: 79, A5: 81, Bb5: 82, C6: 84,
  D6: 86, E6: 88, F6: 89, G6: 91, A6: 93, C7: 96, D7: 98,
};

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
  if (barIndex === 6) return CHORDS.Dm9;
  if (barIndex === 7) return CHORDS.BbMaj7;
  if (barIndex === 8) return CHORDS.C69;
  if (barIndex === 9) return CHORDS.Dm9;
  if (barIndex === 10) return CHORDS.BbMaj7;
  if (barIndex === 11) return CHORDS.Fadd9;
  if (barIndex === 12) return CHORDS.C69;
  if (barIndex === 13) return CHORDS.Am7;
  if (barIndex === 14) return CHORDS.Dm9;
  if (barIndex === 15) return CHORDS.Gm9;
  if (barIndex === 16) return CHORDS.BbMaj7;
  if (barIndex === 17) return CHORDS.C69;
  if (barIndex === 18) return CHORDS.Dm9;
  if (barIndex === 19) return CHORDS.BbMaj7;
  if (barIndex === 20) return CHORDS.Fadd9;
  if (barIndex === 21) return CHORDS.C69;
  if (barIndex === 22) return CHORDS.BbMaj7;
  if (barIndex === 23) return CHORDS.C69;
  if (barIndex === 24) return CHORDS.Dm9;
  if (barIndex === 25) return CHORDS.BbMaj7;
  if (barIndex === 26) return CHORDS.Fadd9;
  if (barIndex === 27) return CHORDS.Gm9;
  if (barIndex === 28) return CHORDS.C69;
  // Act 7: Captain Mode & Simple View (Bars 29-33: 58.0s-68.0s)
  if (barIndex === 29) return CHORDS.Dm9;
  if (barIndex === 30) return CHORDS.Fadd9;
  if (barIndex === 31) return CHORDS.C69;
  if (barIndex === 32) return CHORDS.BbMaj7;
  if (barIndex === 33) return CHORDS.C69;
  // Act 8: Power Bento & Outro CTA (Bars 34-38: 68.0s-78.0s)
  if (barIndex === 34) return CHORDS.Dm9;
  if (barIndex === 35) return CHORDS.BbMaj7;
  if (barIndex === 36) return CHORDS.C69;
  return CHORDS.Dm9;
}

function getSidechainGain(t, depth = 0.72) {
  if (
    t < DROP_SEC ||
    (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) ||
    t >= OUTRO_HIT_SEC + 0.45
  ) {
    return 1.0;
  }
  const beatPos = ((t - DROP_SEC) % BEAT_SEC + BEAT_SEC) % BEAT_SEC;
  if (beatPos < 0.004) {
    return 1.0 - depth * (beatPos / 0.004);
  }
  return 1.0 - depth * Math.exp(-(beatPos - 0.004) * 11.5);
}

// ---------------------------------------------------------------------------
// Drums & Percussion (48 kHz Native, Clean Headroom)
// ---------------------------------------------------------------------------

function synthKick(bufL, bufR, startSec, gain = 0.62, punch = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.40 * SAMPLE_RATE);
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    const freq = 46 + 119 * Math.exp(-t * 36) + 45 * Math.exp(-t * 145);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, t / 0.002) * Math.exp(-t * 8.4);
    const body = Math.sin(phase) * env;
    const click = Math.sin(TWO_PI * 1950 * t) * Math.exp(-t * 280) * 0.24 * punch;
    const sample = softClip((body + click) * 1.25, 1.2) * gain;
    bufL[idx] += sample;
    bufR[idx] += sample;
  }
}

function synthClapSnare(bufL, bufR, startSec, rng, gain = 0.38, bright = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.25 * SAMPLE_RATE);
  const bpL = new SVF();
  const bpR = new SVF();
  const hp = new SVF();
  let tonePhase = 0;
  const flams = [0.0, 0.011, 0.021];

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    const toneFreq = 145 + 65 * Math.exp(-t * 45);
    tonePhase += (TWO_PI * toneFreq) / SAMPLE_RATE;
    const tone = Math.sin(tonePhase) * Math.exp(-t * 24) * 0.42;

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

function synthRollSnare(bufL, bufR, startSec, rng, gain = 0.32, pitchMult = 1.0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.14 * SAMPLE_RATE);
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
    addStereo(bufL, bufR, idx, (tone + noise) * gain, (rng() - 0.5) * 0.25);
  }
}

function synthHiHat(bufL, bufR, startSec, rng, { gain = 0.15, open = false, pan = 0.15 } = {}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round((open ? 0.22 : 0.052) * SAMPLE_RATE);
  const hp = new SVF();
  const bp = new SVF();
  const decay = open ? 11.5 : 62.0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;
    const raw = rng() * 2 - 1;
    const filtered =
      hp.process(raw, 7600, 0.82).high * 0.72 +
      bp.process(raw, 10600, 1.4).band * 0.42;
    const env = Math.min(1, t / 0.0015) * Math.exp(-t * decay);
    addStereo(bufL, bufR, idx, filtered * env * gain, pan);
  }
}

function synthCrash(bufL, bufR, startSec, rng, gain = 0.22, dur = 1.9) {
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
      0.09;
    const l = hpL.process(rng() * 2 - 1 + shimmer, 4400, 0.7).high;
    const r = hpR.process(rng() * 2 - 1 - shimmer, 4600, 0.7).high;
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

  const baseFreq = midiToFreq(N.D1);
  const oscFreq = midiToFreq(N.D2);

  for (let i = 0; i < endIdx; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / SILENCE_START_SEC;
    const fadeIn = Math.min(1, t / 0.25);
    const fadeOut = t > SILENCE_START_SEC - 0.025 ? Math.max(0, (SILENCE_START_SEC - t) / 0.025) : 1.0;
    const env = fadeIn * fadeOut;

    const beatPos = t % BEAT_SEC;
    const pulse = 0.55 + 0.45 * Math.exp(-beatPos * 7.0);

    phaseSub += (TWO_PI * baseFreq) / SAMPLE_RATE;
    const dtA = (oscFreq * 0.996) / SAMPLE_RATE;
    const dtB = (oscFreq * 1.004) / SAMPLE_RATE;
    phaseSawA = (phaseSawA + dtA) % 1;
    phaseSawB = (phaseSawB + dtB) % 1;

    const sawMix = (blepSaw(phaseSawA, dtA) + blepSaw(phaseSawB, dtB)) * 0.5;
    const cutoff = 110 + 480 * Math.pow(progress, 2.2) * pulse;
    const bass =
      Math.sin(phaseSub) * 0.28 +
      svfSub.process(sawMix, cutoff, 1.55).low * 0.22 * pulse;

    const padL =
      Math.sin(TWO_PI * midiToFreq(N.D3) * t) * 0.35 +
      Math.sin(TWO_PI * midiToFreq(N.A3) * 1.002 * t) * 0.25 +
      Math.sin(TWO_PI * midiToFreq(N.E4 - 1) * t) * 0.14 * progress;
    const padR =
      Math.sin(TWO_PI * midiToFreq(N.D3) * 0.998 * t) * 0.35 +
      Math.sin(TWO_PI * midiToFreq(N.A3) * t) * 0.25 +
      Math.sin(TWO_PI * midiToFreq(N.F4) * t) * 0.14 * progress;

    const pL = svfPadL.process(padL, 420 + 1600 * progress * progress, 0.9).low * 0.15;
    const pR = svfPadR.process(padR, 420 + 1600 * progress * progress, 0.9).low * 0.15;

    let riserL = 0;
    let riserR = 0;
    if (t >= 4.0) {
      const rProg = (t - 4.0) / (SILENCE_START_SEC - 4.0);
      const rGain = Math.pow(rProg, 1.8) * 0.28;
      const rFreq = 110 * Math.pow(8.5, rProg * rProg);
      const rDt = rFreq / SAMPLE_RATE;
      phaseRiser = (phaseRiser + rDt) % 1;
      const rSaw = blepSaw(phaseRiser, rDt) * 0.42;
      const rNoise = (rng() * 2 - 1) * 0.75;
      const rCutoff = 320 + 6800 * Math.pow(rProg, 2.3);
      const rBand = svfRiser.process(rNoise + rSaw, rCutoff, 2.3).band;
      const pan = Math.sin(t * 5.0) * 0.35;
      riserL = rBand * rGain * (1 - pan * 0.4);
      riserR = rBand * rGain * (1 + pan * 0.4);
    }

    bufL[i] += (bass + pL + riserL) * env;
    bufR[i] += (bass + pR + riserR) * env;
  }

  for (let b = 0; b < 16; b++) {
    synthKick(bufL, bufR, b * BEAT_SEC, b % 2 === 0 ? 0.26 : 0.16, 0.25);
  }

  const rollHits = [];
  for (let t = 8.0; t < 9.5 - 1e-4; t += 0.25) rollHits.push(t);
  for (let t = 9.5; t < 10.5 - 1e-4; t += 0.125) rollHits.push(t);
  for (let t = 10.5; t < 11.46; t += 0.0625) rollHits.push(t);

  for (const t of rollHits) {
    const prog = (t - 8.0) / 3.5;
    synthRollSnare(bufL, bufR, t, rng, 0.14 + 0.32 * Math.pow(prog, 1.35), 0.92 + 0.55 * prog);
  }

  const glitchCues = [
    { t: 0.02, pan: -0.45, intensity: 0.72 },
    { t: 2.0, pan: 0.5, intensity: 0.8 },
    { t: 4.0, pan: -0.55, intensity: 0.85 },
    { t: 6.0, pan: 0.45, intensity: 0.9 },
    { t: 8.0, pan: -0.35, intensity: 0.95 },
    { t: 9.5, pan: 0.6, intensity: 0.85 },
    { t: 10.5, pan: -0.6, intensity: 0.95 },
  ];
  for (const cue of glitchCues) {
    synthGlitchTick(bufL, bufR, cue.t, rng, cue.intensity, cue.pan);
  }
}

// ---------------------------------------------------------------------------
// Acts 2-8: Driving 120 BPM Groove + Lush Act 7 Captain Bliss Breakdown
// ---------------------------------------------------------------------------

function renderMainDrums(bufL, bufR, rng) {
  const finalBeat = Math.round(OUTRO_HIT_SEC / BEAT_SEC); // 148
  const dropBeat = Math.round(DROP_SEC / BEAT_SEC); // 24

  for (let beat = dropBeat; beat <= finalBeat; beat++) {
    const t = beat * BEAT_SEC;
    if (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) {
      continue; // Pure serene Captain Simple Mode Bliss — zero drums
    }
    const inVoiceBreakdown = t >= 28.0 && t < 32.0;
    const isFinalHit = beat === finalBeat;

    const kickGain = isFinalHit ? 0.68 : inVoiceBreakdown ? 0.48 : 0.60;
    synthKick(bufL, bufR, t, kickGain, inVoiceBreakdown ? 0.65 : 1.0);

    if (isFinalHit) {
      synthCrash(bufL, bufR, t, rng, 0.25, 3.2);
      break;
    }

    if (beat % 2 === 1) {
      const snareGain = inVoiceBreakdown ? 0.22 : t >= 48.0 ? 0.40 : 0.36;
      synthClapSnare(bufL, bufR, t, rng, snareGain, t >= 36.0 ? 1.1 : 1.0);
    }

    for (let sub = 0; sub < 4; sub++) {
      const swing = sub % 2 === 1 ? 0.008 : 0;
      const ht = t + sub * SIXTEENTH_SEC + swing;
      if (ht >= CAPTAIN_BLISS_START_SEC && ht < CAPTAIN_BLISS_END_SEC) continue;
      const isOpen = sub === 2 && beat % 2 === 1 && !inVoiceBreakdown && t >= 18.0;
      const baseHat = inVoiceBreakdown ? 0.08 : t >= 48.0 ? 0.15 : 0.13;
      const vel = sub === 0 ? 0.45 : sub === 2 ? 1.0 : 0.58;
      synthHiHat(bufL, bufR, ht, rng, {
        gain: baseHat * vel,
        open: isOpen,
        pan: sub % 2 === 0 ? -0.18 : 0.22,
      });
    }

    if (beat === 24 || beat === 36 || beat === 72 || beat === 96 || beat === 116 || beat === 136) {
      synthCrash(bufL, bufR, t, rng, beat === 24 ? 0.28 : 0.18, 1.8);
    }

    if (beat === 55 || beat === 71 || beat === 95 || beat === 115) {
      synthRollSnare(bufL, bufR, t + 0.125, rng, 0.19, 0.95);
      synthRollSnare(bufL, bufR, t + 0.25, rng, 0.25, 1.08);
      synthRollSnare(bufL, bufR, t + 0.375, rng, 0.30, 1.22);
    }
  }
}

function renderSynthBass(bufL, bufR) {
  const startIdx = Math.round(DROP_SEC * SAMPLE_RATE);
  const svf = new SVF();

  let phaseSub = 0;
  let phaseSaw1 = 0;
  let phaseSaw2 = 0;
  let smoothBlissSubFreq = midiToFreq(N.F1);

  const pattern = [1, 0, 1, 2, 1, 0, 1, 1, 1, 0, 2, 1, 1, 2, 1, 0];

  for (let i = startIdx; i < TOTAL_SAMPLES; i++) {
    const t = i / SAMPLE_RATE;
    const barIdx = Math.floor(t / BAR_SEC);
    const chord = getChordForBar(barIdx);

    if (t >= OUTRO_HIT_SEC) {
      const ot = t - OUTRO_HIT_SEC;
      const freq = midiToFreq(N.D1);
      phaseSub += (TWO_PI * freq) / SAMPLE_RATE;
      const env = Math.exp(-ot * 1.15) * clamp((TOTAL_SECONDS - t) / 0.8, 0, 1);
      const sub = Math.sin(phaseSub) * 0.34 * env;
      bufL[i] += sub;
      bufR[i] += sub;
      continue;
    }

    // Act 7 Captain Bliss (61.0s-68.0s): Warm serene harmonic sub drone following chord root
    if (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) {
      const targetFreq = midiToFreq(chord.bass);
      smoothBlissSubFreq += (targetFreq - smoothBlissSubFreq) * 0.0008;
      phaseSub += (TWO_PI * smoothBlissSubFreq) / SAMPLE_RATE;
      const localIn = Math.min(1, (t - CAPTAIN_BLISS_START_SEC) / 0.45);
      const localOut = Math.min(1, (CAPTAIN_BLISS_END_SEC - t) / 0.25);
      const sub = (Math.sin(phaseSub) * 0.85 + Math.sin(phaseSub * 2) * 0.15) * 0.22 * localIn * localOut;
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
        ? 0.24 * Math.exp(-stepPos * 7)
        : Math.min(1, stepPos / 0.04) * Math.exp(-stepPos * 2.2);

    const inVoiceBreakdown = t >= 28.0 && t < 32.0;
    const energy = inVoiceBreakdown ? 0.56 : t >= 48.0 ? 1.02 : 0.92;
    const saw = (blepSaw(phaseSaw1, dt1) + blepSaw(phaseSaw2, dt2)) * 0.5;
    const cutoff =
      (inVoiceBreakdown ? 360 : 620) +
      (mode === 2 ? 920 : 650) * Math.exp(-stepPos * 5.5) * energy;

    const filteredSaw = svf.process(saw, cutoff, 1.3).low;
    const sidechain = getSidechainGain(t, 0.74);

    const sample =
      softClip((Math.sin(phaseSub) * 0.44 + filteredSaw * 0.38) * noteEnv, 1.15) *
      sidechain *
      0.42 *
      energy;

    bufL[i] += sample;
    bufR[i] += sample;
  }
}

function renderChordPads(bufL, bufR, wetInL, wetInR) {
  const startIdx = Math.round(DROP_SEC * SAMPLE_RATE);
  const svfL = new SVF();
  const svfR = new SVF();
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
      const detune = (v - 2) * 0.0020;
      const dtL = (freq * (1 - detune)) / SAMPLE_RATE;
      const dtR = (freq * (1 + detune + 0.0012)) / SAMPLE_RATE;
      phasesL[v] = (phasesL[v] + dtL) % 1;
      phasesR[v] = (phasesR[v] + dtR) % 1;

      const triL = triangleWave(phasesL[v]);
      const triR = triangleWave(phasesR[v]);
      const sawL = blepSaw(phasesL[v], dtL);
      const sawR = blepSaw(phasesR[v], dtR);

      sumL += (triL * 0.58 + sawL * 0.42) * 0.2;
      sumR += (triR * 0.58 + sawR * 0.42) * 0.2;
    }

    let cutoff = 1450 + 520 * Math.sin(t * 0.65);
    let gain = 0.20;
    let wetSend = 0.32;

    if (t >= 28.0 && t < 32.0) {
      cutoff = 900;
      gain = 0.16;
    } else if (t >= 36.0 && t < 48.0) {
      cutoff = 2050 + 550 * Math.sin(t * 1.1);
      gain = 0.22;
    } else if (t >= 48.0 && t < CAPTAIN_BLISS_START_SEC) {
      cutoff = 2300 + 480 * Math.sin(t * 0.8);
      gain = 0.23;
    } else if (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) {
      // Lush tranquil low-passed pad + shimmer reverb send for Act 7 Captain Bliss
      cutoff = 1120 + 420 * Math.sin((t - CAPTAIN_BLISS_START_SEC) * 0.85);
      gain = 0.27;
      wetSend = 0.78;
    } else if (t >= CAPTAIN_BLISS_END_SEC && t < OUTRO_HIT_SEC) {
      cutoff = 2400 + 480 * Math.sin(t * 0.85);
      gain = 0.24;
    } else if (t >= OUTRO_HIT_SEC) {
      const ot = t - OUTRO_HIT_SEC;
      const tailEnv = Math.exp(-ot * 0.62) * clamp((TOTAL_SECONDS - t) / 0.85, 0, 1);
      cutoff = 2600 * Math.exp(-ot * 0.55) + 320;
      gain = 0.28 * tailEnv;
      wetSend = 0.65;
    }

    const sidechain = t >= OUTRO_HIT_SEC ? 1.0 : getSidechainGain(t, 0.68);
    const outL = svfL.process(sumL, cutoff, 0.85).low * sidechain * gain;
    const outR = svfR.process(sumR, cutoff, 0.85).low * sidechain * gain;

    bufL[i] += outL;
    bufR[i] += outR;
    wetInL[i] += outL * wetSend;
    wetInR[i] += outR * wetSend;
  }
}

function synthPluck(bufL, bufR, wetInL, wetInR, startSec, freq, {
  gain = 0.12,
  dur = 0.22,
  cutoff = 3200,
  pan = 0,
  sidechainAware = true,
  wetSend = 0.45,
} = {}) {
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
    const filtered = svf.process(raw, fc, 1.2).low;
    const sc = sidechainAware ? getSidechainGain(gt, 0.52) : 1.0;
    const val = filtered * env * gain * sc;

    addStereo(bufL, bufR, idx, val, pan);
    addStereo(wetInL, wetInR, idx, val * wetSend, pan);
  }
}

function renderArpeggios(bufL, bufR, wetInL, wetInR) {
  const startStep = Math.round(DROP_SEC / SIXTEENTH_SEC);
  const endStep = Math.round(OUTRO_HIT_SEC / SIXTEENTH_SEC);

  for (let step = startStep; step < endStep; step++) {
    const t = step * SIXTEENTH_SEC;
    // During Act 7 Captain Bliss (61.0s-68.0s), replace driving 16th arp with spacious calm Bliss notes
    if (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) {
      if (step % 6 !== 0) continue;
      const barIdx = Math.floor(t / BAR_SEC);
      const chord = getChordForBar(barIdx);
      const midi = chord.arp[step % chord.arp.length] + 12;
      synthPluck(bufL, bufR, wetInL, wetInR, t, midiToFreq(midi), {
        gain: 0.075,
        dur: 0.65,
        cutoff: 2200,
        pan: ((step % 4) - 1.5) * 0.35,
        sidechainAware: false,
        wetSend: 0.85,
      });
      continue;
    }

    const barIdx = Math.floor(t / BAR_SEC);
    const chord = getChordForBar(barIdx);
    const inVoiceBreakdown = t >= 28.0 && t < 32.0;
    const isHighSparkle = t >= 36.0;
    const isPeak = t >= 48.0;

    if (inVoiceBreakdown && step % 2 === 1) continue;

    let midi = chord.arp[step % chord.arp.length];
    if (isHighSparkle && step % 4 === 3) midi += 12;

    const pan = ((step % 4) - 1.5) * 0.34;
    const accent = step % 4 === 0 ? 1.0 : step % 2 === 0 ? 0.82 : 0.64;
    const gain = (inVoiceBreakdown ? 0.075 : isPeak ? 0.125 : 0.105) * accent;
    const cutoff = inVoiceBreakdown ? 1800 : isHighSparkle ? 4200 : 3100;

    synthPluck(bufL, bufR, wetInL, wetInR, t, midiToFreq(midi), {
      gain,
      dur: 0.21,
      cutoff,
      pan,
      sidechainAware: true,
      wetSend: 0.45,
    });
  }

  // FIXED: All 6 outro crystalline arp reflections properly anchored to OUTRO_HIT_SEC (74.0s-77.0s)
  const outroNotes = [
    { t: OUTRO_HIT_SEC, midi: N.D5, gain: 0.13, pan: 0.0 },
    { t: OUTRO_HIT_SEC + 0.375, midi: N.A5, gain: 0.11, pan: -0.45 },
    { t: OUTRO_HIT_SEC + 0.75, midi: N.E6, gain: 0.095, pan: 0.45 },
    { t: OUTRO_HIT_SEC + 1.125, midi: N.F6, gain: 0.075, pan: -0.55 },
    { t: OUTRO_HIT_SEC + 1.5, midi: N.A5, gain: 0.055, pan: 0.55 },
    { t: OUTRO_HIT_SEC + 1.875, midi: N.D6, gain: 0.04, pan: -0.35 },
  ];
  for (const n of outroNotes) {
    synthPluck(bufL, bufR, wetInL, wetInR, n.t, midiToFreq(n.midi), {
      gain: n.gain,
      dur: 0.9,
      cutoff: 3600,
      pan: n.pan,
      sidechainAware: false,
      wetSend: 0.85,
    });
  }
}

// ---------------------------------------------------------------------------
// Frame-Accurate Hero SFX Cues (All 8 Acts)
// ---------------------------------------------------------------------------

function synthGlitchTick(bufL, bufR, startSec, rng, intensity = 0.85, pan = 0) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.075 * SAMPLE_RATE);
  const bp = new SVF();
  let hold = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;
    if (i % 15 === 0) hold = rng() * 2 - 1;
    const fm = Math.sin(TWO_PI * (920 + 1800 * Math.sin(TWO_PI * 190 * t)) * t);
    const gate = (i % 700) < 420 ? 1.0 : 0.15;
    const env = Math.exp(-t * 48) * gate;
    const sig = bp.process(hold * 0.65 + fm * 0.35, 2900, 1.8).band;
    addStereo(bufL, bufR, idx, sig * env * 0.32 * intensity, pan);
  }
}

function synthDropImpact(bufL, bufR, wetL, wetR, startSec, rng) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(1.65 * SAMPLE_RATE);
  const hp = new SVF();
  let subPhase = 0;
  const stabFreqs = [N.D4, N.A4, N.C5, N.E5, N.F5, N.A5].map(midiToFreq);

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;

    const subFreq = 34 + 101 * Math.exp(-t * 14);
    subPhase += (TWO_PI * subFreq) / SAMPLE_RATE;
    const sub = Math.sin(subPhase) * Math.exp(-t * 2.4) * 0.44;

    let stab = 0;
    for (let k = 0; k < stabFreqs.length; k++) {
      stab += Math.sin(TWO_PI * stabFreqs[k] * t) * 0.11;
    }
    const stabEnv = Math.min(1, t / 0.004) * Math.exp(-t * 5.2);
    const air = hp.process(rng() * 2 - 1, 2400 + 3000 * Math.exp(-t * 4), 0.7).high;
    const airEnv = Math.exp(-t * 3.8) * 0.24;

    bufL[idx] += sub + stab * stabEnv + air * airEnv;
    bufR[idx] += sub + stab * stabEnv - air * airEnv * 0.85;
    wetL[idx] += stab * stabEnv * 0.65;
    wetR[idx] += stab * stabEnv * 0.65;
  }
}

function synthPresetPop(bufL, bufR, startSec, baseFreq = 580, pan = 0, gain = 0.18) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.085 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const t = i / SAMPLE_RATE;
    const freq = baseFreq * (1 + 0.65 * (1 - Math.exp(-t * 65)));
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 44);
    const sig = (Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.2) * env * gain;
    addStereo(bufL, bufR, idx, sig, pan);
  }
}

function synthMicChime(bufL, bufR, wetL, wetR, startSec) {
  const tones = [
    { offset: 0.0, freq: midiToFreq(N.A5), pan: -0.25, gain: 0.19 },
    { offset: 0.11, freq: midiToFreq(N.E6), pan: 0.25, gain: 0.21 },
  ];
  for (const tone of tones) {
    const startIdx = Math.round((startSec + tone.offset) * SAMPLE_RATE);
    const len = Math.round(0.65 * SAMPLE_RATE);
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
      addStereo(wetL, wetR, idx, bell * env * tone.gain * 0.55, tone.pan);
    }
  }
}

function synthWhoosh(bufL, bufR, startSec, rng, { dur = 0.42, panStart = -0.7, panEnd = 0.7, gain = 0.19, bright = 1.0 } = {}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();
  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
    const p = i / len;
    const env = Math.sin(Math.PI * p);
    const cutoff = (380 + 3600 * Math.pow(env, 1.4)) * bright;
    const sig = bp.process(rng() * 2 - 1, cutoff, 2.1).band;
    addStereo(bufL, bufR, idx, sig * env * gain, panStart + (panEnd - panStart) * p);
  }
}

function synthAiSparkleSweep(bufL, bufR, wetL, wetR, startSec, rng) {
  synthWhoosh(bufL, bufR, startSec, rng, {
    dur: 1.35,
    panStart: -0.75,
    panEnd: 0.75,
    gain: 0.20,
    bright: 1.35,
  });
  const notes = [N.D5, N.F5, N.A5, N.C6, N.D6, N.E6, N.F6, N.A6, N.C7, N.D7];
  for (let n = 0; n < notes.length; n++) {
    const nt = startSec + 0.12 + n * 0.095;
    const freq = midiToFreq(notes[n]);
    const pan = -0.65 + (n / (notes.length - 1)) * 1.3;
    const startIdx = Math.round(nt * SAMPLE_RATE);
    const len = Math.round(0.55 * SAMPLE_RATE);
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= TOTAL_SAMPLES) continue;
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * 7.5);
      const chime =
        Math.sin(TWO_PI * freq * t) * 0.7 +
        Math.sin(TWO_PI * freq * 2.0 * t) * 0.22 +
        Math.sin(TWO_PI * freq * 4.0 * t) * 0.08 * Math.exp(-t * 20);
      addStereo(bufL, bufR, idx, chime * env * 0.14, pan);
      addStereo(wetL, wetR, idx, chime * env * 0.11, pan);
    }
  }
}

function synthDagPing(bufL, bufR, wetL, wetR, startSec, midi, pan = 0, gain = 0.17) {
  const freq = midiToFreq(midi);
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(0.42 * SAMPLE_RATE);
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
    addStereo(wetL, wetR, idx, ping * env * gain * 0.45, pan);
  }
}

function renderAllSfx(bufL, bufR, wetL, wetR, rng) {
  // Act 2 (12.0s): Bass Drop Impact
  synthDropImpact(bufL, bufR, wetL, wetR, DROP_SEC, rng);

  // Act 3 (18.0s-28.0s): Agent Preset UI pops
  synthWhoosh(bufL, bufR, 17.7, rng, { dur: 0.45, panStart: -0.6, panEnd: 0.6, gain: 0.18 });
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
    synthPresetPop(bufL, bufR, p.t, p.freq, p.pan, 0.18);
  }

  // Act 4 (28.0s-36.0s): Local Voice chime & transition swell
  synthMicChime(bufL, bufR, wetL, wetR, COMP.cues.act4VoiceChime.sec);
  synthPresetPop(bufL, bufR, 31.0, 740, -0.2, 0.14);
  synthPresetPop(bufL, bufR, 33.5, 880, 0.2, 0.15);
  synthWhoosh(bufL, bufR, 35.4, rng, { dur: 0.65, panStart: -0.65, panEnd: 0.65, gain: 0.19, bright: 1.25 });

  // Act 5 (36.0s-48.0s): Theme swaps + AI Sparkle Sweep
  const themeSwaps = [36.0, 37.5, 39.0, 40.5, 42.0, 43.5];
  themeSwaps.forEach((t, idx) => {
    const dir = idx % 2 === 0 ? 1 : -1;
    synthWhoosh(bufL, bufR, t - 0.15, rng, {
      dur: 0.38,
      panStart: -0.6 * dir,
      panEnd: 0.6 * dir,
      gain: 0.17,
      bright: 1.15,
    });
  });
  synthAiSparkleSweep(bufL, bufR, wetL, wetR, COMP.cues.act5AiSparkle.sec, rng);
  synthDropImpact(bufL, bufR, wetL, wetR, COMP.cues.act5NeonReveal.sec, rng);

  // Act 6 (48.0s-58.0s): Teamwork DAG completion pings
  synthWhoosh(bufL, bufR, 47.65, rng, { dur: 0.45, panStart: 0.65, panEnd: -0.65, gain: 0.18 });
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
    synthDagPing(bufL, bufR, wetL, wetR, d.t, d.midi, d.pan, 0.16);
  }
  synthDagPing(bufL, bufR, wetL, wetR, 56.5, N.D6, -0.35, 0.15);
  synthDagPing(bufL, bufR, wetL, wetR, 56.5, N.F6, 0.0, 0.15);
  synthDagPing(bufL, bufR, wetL, wetR, 56.5, N.A6, 0.35, 0.15);

  // Act 7 (58.0s-68.0s): Upgraded Captain Mode Chaos -> Bliss breakdown (cues.json synced)
  synthWhoosh(bufL, bufR, COMP.cues.act7CaptainStart.sec - 0.3, rng, {
    dur: 0.45,
    panStart: -0.6,
    panEnd: 0.6,
    gain: 0.19,
  });
  synthTactileClick(bufL, bufR, wetL, wetR, CAPTAIN_CLICK_SEC, rng, {
    pan: COMP.cues.act7ToggleClick.pan ?? 0.15,
    amp: 0.38,
  });
  synthBloomHarp(bufL, bufR, wetL, wetR, CAPTAIN_BLISS_START_SEC, {
    midi: COMP.cues.act7BlissStart.midi ?? 65,
    amp: 0.19,
  });
  synthBlissChime(bufL, bufR, wetL, wetR, COMP.cues.act7WorkstreamDone1.sec, {
    midi: COMP.cues.act7WorkstreamDone1.midi ?? 76,
    pan: COMP.cues.act7WorkstreamDone1.pan ?? -0.3,
    amp: 0.18,
  });
  synthBlissChime(bufL, bufR, wetL, wetR, COMP.cues.act7WorkstreamDone2.sec, {
    midi: COMP.cues.act7WorkstreamDone2.midi ?? 79,
    pan: COMP.cues.act7WorkstreamDone2.pan ?? 0.0,
    amp: 0.18,
  });
  synthBlissChime(bufL, bufR, wetL, wetR, COMP.cues.act7WorkstreamDone3.sec, {
    midi: COMP.cues.act7WorkstreamDone3.midi ?? 84,
    pan: COMP.cues.act7WorkstreamDone3.pan ?? 0.3,
    amp: 0.19,
  });

  // Act 8 (68.0s-78.0s): Bento card pops + Final Heroic Hit @ 74.0s
  synthWhoosh(bufL, bufR, CAPTAIN_BLISS_END_SEC - 0.35, rng, {
    dur: 0.45,
    panStart: -0.6,
    panEnd: 0.6,
    gain: 0.19,
  });
  const bentoPops = [68.5, 69.0, 69.5, 70.0, 70.5, 71.0];
  bentoPops.forEach((t, idx) => {
    synthPresetPop(bufL, bufR, t, 560 + idx * 75, idx % 2 === 0 ? -0.35 : 0.35, 0.15);
  });
  synthDropImpact(bufL, bufR, wetL, wetR, OUTRO_HIT_SEC, rng);
}

// ---------------------------------------------------------------------------
// Main Entrypoint
// ---------------------------------------------------------------------------

function main() {
  const t0 = Date.now();
  const rng = createRng(0x48454c58);

  const sfxDryL = new Float32Array(TOTAL_SAMPLES);
  const sfxDryR = new Float32Array(TOTAL_SAMPLES);
  const sfxWetL = new Float32Array(TOTAL_SAMPLES);
  const sfxWetR = new Float32Array(TOTAL_SAMPLES);
  renderAllSfx(sfxDryL, sfxDryR, sfxWetL, sfxWetR, rng);

  const externalStem = loadExternalMusicStem({
    trackId: path.basename(COMP.audioFile, ".wav"),
    totalSamples: TOTAL_SAMPLES,
    silenceWindows: [[SILENCE_START_SEC, SILENCE_END_SEC]],
  });

  const reverb = new HadamardShimmerReverb({
    dampingHz: 4600,
    shimmerAmount: 0.16,
    modDepthSamples: 5.5,
  });

  let premasterL;
  let premasterR;
  let musicSource = "procedural";
  let stemFiles = [];

  if (externalStem) {
    musicSource = "external-stem";
    stemFiles = externalStem.sources;
    const sfxBusL = new Float32Array(TOTAL_SAMPLES);
    const sfxBusR = new Float32Array(TOTAL_SAMPLES);
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const [rL, rR] = reverb.process(sfxWetL[i], sfxWetR[i], 0.72);
      sfxBusL[i] = sfxDryL[i] + rL * 0.65;
      sfxBusR[i] = sfxDryR[i] + rR * 0.65;
    }
    const mixed = mixStemWithSfxDucking(externalStem.left, externalStem.right, sfxBusL, sfxBusR);
    premasterL = mixed.left;
    premasterR = mixed.right;
  } else {
    const dryL = new Float32Array(TOTAL_SAMPLES);
    const dryR = new Float32Array(TOTAL_SAMPLES);
    const wetInL = new Float32Array(TOTAL_SAMPLES);
    const wetInR = new Float32Array(TOTAL_SAMPLES);

    renderAct1Tension(dryL, dryR, rng);
    renderMainDrums(dryL, dryR, rng);
    renderSynthBass(dryL, dryR);
    renderChordPads(dryL, dryR, wetInL, wetInR);
    renderArpeggios(dryL, dryR, wetInL, wetInR);

    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      dryL[i] += sfxDryL[i];
      dryR[i] += sfxDryR[i];
      wetInL[i] += sfxWetL[i];
      wetInR[i] += sfxWetR[i];
    }

    const pingPong = new StereoPingPongDelay(0.375, 0.25);
    const hpSendL = new SVF();
    const hpSendR = new SVF();
    const glue = new BusCompressor({
      thresholdDb: -10,
      ratio: 1.6,
      attackMs: 18,
      releaseMs: 140,
      makeupDb: 0.5,
    });

    premasterL = new Float32Array(TOTAL_SAMPLES);
    premasterR = new Float32Array(TOTAL_SAMPLES);

    const blissStartIdx = Math.round(CAPTAIN_BLISS_START_SEC * SAMPLE_RATE);
    const blissEndIdx = Math.round(CAPTAIN_BLISS_END_SEC * SAMPLE_RATE);

    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const t = i / SAMPLE_RATE;
      const sendL = hpSendL.process(wetInL[i], 280, 0.707).high;
      const sendR = hpSendR.process(wetInR[i], 280, 0.707).high;
      const [dL, dR] = pingPong.process(sendL, sendR, 0.30);
      const inBliss = i >= blissStartIdx && i < blissEndIdx;
      const [rL, rR] = reverb.process(sendL + dL * 0.3, sendR + dR * 0.3, inBliss ? 0.80 : 0.64);

      // Cinematic macro-dynamics contour across all 8 Acts (target LRA 4.5-8.5 LU)
      let macroGain = 1.0;
      if (t < SILENCE_START_SEC) {
        macroGain = 0.56 + 0.42 * Math.pow(t / SILENCE_START_SEC, 1.4);
      } else if (t >= 28.0 && t < 32.0) {
        macroGain = 0.66;
      } else if (t >= 32.0 && t < 36.0) {
        macroGain = 0.66 + 0.36 * ((t - 32.0) / 4.0);
      } else if (t >= 36.0 && t < 58.0) {
        macroGain = 1.08;
      } else if (t >= CAPTAIN_BLISS_START_SEC && t < CAPTAIN_BLISS_END_SEC) {
        macroGain = 0.54 + 0.14 * ((t - CAPTAIN_BLISS_START_SEC) / (CAPTAIN_BLISS_END_SEC - CAPTAIN_BLISS_START_SEC));
      } else if (t >= CAPTAIN_BLISS_END_SEC && t < OUTRO_HIT_SEC) {
        macroGain = 1.04;
      } else if (t >= OUTRO_HIT_SEC) {
        macroGain = 0.96;
      }

      const [gL, gR] = glue.process(
        (dryL[i] + dL * 0.26 + rL * (inBliss ? 0.75 : 0.45)) * macroGain,
        (dryR[i] + dR * 0.26 + rR * (inBliss ? 0.75 : 0.45)) * macroGain
      );
      premasterL[i] = gL;
      premasterR[i] = gR;
    }
  }

  // Enforce razor-sharp 0.5s pre-drop silence (11.500s-12.000s) AFTER reverb/delay
  const silenceStart = Math.round(SILENCE_START_SEC * SAMPLE_RATE);
  const silenceEnd = Math.round(SILENCE_END_SEC * SAMPLE_RATE);
  const microFade = Math.round(0.008 * SAMPLE_RATE);
  for (let i = Math.max(0, silenceStart - microFade); i < silenceStart; i++) {
    const g = (silenceStart - i) / microFade;
    premasterL[i] *= g;
    premasterR[i] *= g;
  }
  for (let i = silenceStart; i < silenceEnd; i++) {
    premasterL[i] = 0;
    premasterR[i] = 0;
  }

  // Smooth 40ms fade-out at 78.0s
  const endFade = Math.round(0.04 * SAMPLE_RATE);
  for (let i = 0; i < endFade; i++) {
    const idx = TOTAL_SAMPLES - 1 - i;
    const g = i / endFade;
    premasterL[idx] *= g;
    premasterR[idx] *= g;
  }

  // Two-pass FFmpeg EBU R128 mastering + verification
  const metrics = masterWithFfmpegEbuR128({
    left: premasterL,
    right: premasterR,
    outPath: OUT_PATH,
    durationSeconds: TOTAL_SECONDS,
    audioSpec: CONTRACT.audioSpec,
  });

  // Record deterministic beat grid + cues + mastering metrics into cue-sheet.json
  const beats = buildBeatGrid({
    startSec: 0,
    endSec: TOTAL_SECONDS,
    bpm: BPM,
    fps: CONTRACT.fps,
    phaseName: "main",
  });

  const cuesList = Object.entries(COMP.cues).map(([name, c]) => ({ name, ...c }));
  recordTrackCueSheet(
    "helixPromo",
    {
      audioFile: COMP.audioFile,
      durationSeconds: COMP.durationSeconds,
      durationFrames: COMP.durationFrames,
      bpm: BPM,
      key: COMP.key,
      musicSource,
      stemFiles,
      acts: COMP.acts,
      cues: cuesList,
      beats,
      mastering: metrics,
    },
    CONTRACT
  );

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[audio] Mastered ${path.basename(OUT_PATH)} (${metrics.durationSec.toFixed(2)}s, ${(metrics.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB, ${musicSource}) ` +
      `| I=${metrics.integratedLufs.toFixed(1)} LUFS | TP=${metrics.truePeakDbtp.toFixed(1)} dBTP | LRA=${metrics.lraLu.toFixed(1)} LU (${elapsed}s)`
  );
}

main();
