/**
 * Procedural 120 BPM Modern Tech-Electronic Soundtrack for the
 * Helix Multi-Model Agent Teamwork Social Video (X & LinkedIn).
 *
 * Output: `promo/public/audio/teamwork-social.wav`
 * Specs : 44.1 kHz · 16-bit signed PCM · Stereo WAV · 42.00s exact (1,260 frames @ 30 FPS)
 *
 * Musical Structure (120 BPM = 0.50s/beat, 2.00s/bar, 21 bars = 42.0s):
 *   - Bar 0–1   (0.0s–2.5s) : Intro swell + crisp drop chime on Beat 1 (2.5s)
 *   - Bar 1–4   (2.5s–8.0s) : Beat 1 (Team Setup) — Warm deep bass + soft groove + lush Dm9/Bbmaj7 pads
 *   - Bar 4–10  (8.0s–20.5s): Beat 2 (Full 3-Stage DAG) — Full shimmering arp + rhythmic groove + stereo completion chimes:
 *       * ~11.5s: T1 & T2 parallel complete chime
 *       * ~15.5s: T3 remote Linux complete chime
 *       * ~19.0s: T4 Reviewer & DAG complete chord bloom
 *   - Bar 10–14 (20.5s–27.5s): Beat 3 (Tasks & Worktree Merge) — Smooth cruising groove + merge tick
 *   - Bar 14–16 (27.5s–32.5s): Beat 4 (Workers & Remote Nodes) — Bright melodic lift
 *   - Bar 16–19 (32.5s–38.5s): Beat 5 (Shared Feed & Handoffs) — Flowing warm pads + gentle arp
 *   - Bar 19–21 (38.5s–42.0s): Outro CTA — Final resonant Dm9 chord hit @ 38.5s -> lush fade tail to 42.0s
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../public/audio/teamwork-social.wav");

const SAMPLE_RATE = 44100;
const NUM_CHANNELS = 2;
const BITS_PER_SAMPLE = 16;

const BPM = 120;
const BEAT_SEC = 60 / BPM; // 0.50s
const BAR_SEC = BEAT_SEC * 4; // 2.00s
const SIXTEENTH_SEC = BEAT_SEC / 4; // 0.125s
const TOTAL_SECONDS = 48.0;
const TOTAL_SAMPLES = Math.round(TOTAL_SECONDS * SAMPLE_RATE);
const TWO_PI = Math.PI * 2;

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

const rng = createRng(0x48454c49);

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// D minor / Dorian uplifting tech progression (4-bar loop)
// Bar % 4: 0 -> Dm9, 1 -> Bbmaj7, 2 -> Fmaj7, 3 -> Cadd9
const CHORDS = [
  { root: 38, notes: [50, 53, 57, 60, 64] }, // Dm9
  { root: 34, notes: [46, 50, 53, 57, 62] }, // Bbmaj7
  { root: 41, notes: [53, 57, 60, 64, 67] }, // Fmaj7
  { root: 36, notes: [48, 52, 55, 62, 67] }, // Cadd9
];

const left = new Float32Array(TOTAL_SAMPLES);
const right = new Float32Array(TOTAL_SAMPLES);

function addSample(idx, l, r) {
  if (idx < 0 || idx >= TOTAL_SAMPLES) return;
  left[idx] += l;
  right[idx] += r;
}

function addMonoPanned(idx, v, pan) {
  // pan: -1 (left) .. +1 (right)
  const angle = (pan + 1) * 0.25 * Math.PI;
  addSample(idx, v * Math.cos(angle), v * Math.sin(angle));
}

// ---------------------------------------------------------------------------
// 1. Lush Stereo Pad (Detuned warm triangle + sine harmonics)
// ---------------------------------------------------------------------------
function synthPad() {
  const numBars = 23; // bars 0..22 (bar 22 rings out into 48s)
  for (let bar = 0; bar < numBars; bar++) {
    const chord = CHORDS[bar % CHORDS.length];
    const startSec = bar * BAR_SEC;
    const durSec = bar === 22 ? 4.0 : BAR_SEC + 0.35;
    const startSample = Math.floor(startSec * SAMPLE_RATE);
    const len = Math.floor(durSec * SAMPLE_RATE);
    const barGain = bar === 0 ? 0.055 : bar >= 22 ? 0.075 : 0.068;

    for (let nIdx = 0; nIdx < chord.notes.length; nIdx++) {
      const freq = midiToFreq(chord.notes[nIdx]);
      const pan = ((nIdx / (chord.notes.length - 1)) * 2 - 1) * 0.55;
      const detune = 1 + (nIdx % 2 === 0 ? 0.0022 : -0.0022);
      const freq2 = freq * detune;

      for (let i = 0; i < len; i++) {
        const t = i / SAMPLE_RATE;
        const env =
          Math.min(1, t / 0.22) *
          (t > durSec - 0.55 ? Math.max(0, (durSec - t) / 0.55) : 1);
        const s1 = Math.sin(TWO_PI * freq * t);
        const s2 = Math.sin(TWO_PI * freq2 * t) * 0.6;
        const s3 = Math.sin(TWO_PI * freq * 2 * t) * 0.14;
        const val = (s1 + s2 + s3) * env * barGain;
        addMonoPanned(startSample + i, val, pan);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Warm Rolling Synth Bass (8th-note pulse from 2.5s to 38.5s)
// ---------------------------------------------------------------------------
function synthBass() {
  const stepSec = BEAT_SEC / 2; // 8th notes (0.25s)
  const totalSteps = Math.floor(44.5 / stepSec);
  for (let step = 10; step < totalSteps; step++) {
    const startSec = step * stepSec;
    const bar = Math.floor(startSec / BAR_SEC);
    const chord = CHORDS[bar % CHORDS.length];
    const inBar = step % 8;
    // Syncopated groovy pattern: strong on 0, 2, 3, 4, 6, 7
    const accent =
      inBar === 0 ? 1.0 : inBar === 4 ? 0.92 : inBar === 2 || inBar === 6 ? 0.72 : 0.45;
    const noteMidi = inBar === 7 ? chord.root + 12 : chord.root;
    const freq = midiToFreq(noteMidi);
    const startSample = Math.floor(startSec * SAMPLE_RATE);
    const dur = stepSec * 0.88;
    const len = Math.floor(dur * SAMPLE_RATE);

    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.008) * Math.exp(-t * 7.5);
      // Warm low-passed saw-like blend (fundamental + 2nd + 3rd harmonic)
      const fund = Math.sin(TWO_PI * freq * t);
      const h2 = Math.sin(TWO_PI * freq * 2 * t) * 0.38 * Math.exp(-t * 10);
      const h3 = Math.sin(TWO_PI * freq * 3 * t) * 0.16 * Math.exp(-t * 14);
      const val = (fund + h2 + h3) * env * accent * 0.24;
      addSample(startSample + i, val, val);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Soft Electronic Drums (Kick, Crisp Clap/Snare, Shimmering Hi-Hat)
// ---------------------------------------------------------------------------
function synthKick(startSec, gain = 0.34) {
  const startSample = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.24 * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const freq = 46 + 98 * Math.exp(-t * 36);
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 14);
    const click = Math.exp(-t * 180) * 0.22;
    const v = (Math.sin(phase) + click) * env * gain;
    addSample(startSample + i, v, v);
  }
}

function synthHat(startSec, open = false, gain = 0.055, pan = 0.15) {
  const startSample = Math.floor(startSec * SAMPLE_RATE);
  const dur = open ? 0.14 : 0.045;
  const len = Math.floor(dur * SAMPLE_RATE);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    const hp = white - prev * 0.85;
    prev = white;
    const env = Math.min(1, t / 0.002) * Math.exp(-t * (open ? 22 : 68));
    addMonoPanned(startSample + i, hp * env * gain, pan);
  }
}

function synthClap(startSec, gain = 0.13) {
  const startSample = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.16 * SAMPLE_RATE);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const burst =
      (t < 0.012 || (t > 0.018 && t < 0.03) ? 1.0 : 0.7) * Math.exp(-t * 24);
    const white = rng() * 2 - 1;
    lp = lp * 0.55 + white * 0.45;
    const bp = white - lp;
    const v = bp * burst * gain;
    addSample(startSample + i, v * 0.95, v * 1.05);
  }
}

function synthDrums() {
  // Groove runs from 2.5s to 44.0s
  const totalBeats = Math.floor(44.0 / BEAT_SEC);
  for (let beat = 5; beat < totalBeats; beat++) {
    const t = beat * BEAT_SEC;
    const inBar = beat % 4;
    const energy = t >= 8.0 && t <= 34.0 ? 1.0 : 0.8;
    // Four-on-the-floor warm kick
    synthKick(t, 0.30 * energy);
    // Soft clap on beats 2 & 4
    if (inBar === 1 || inBar === 3) {
      synthClap(t, 0.11 * energy);
    }
    // Crisp 16th hi-hats
    synthHat(t, false, 0.038 * energy, -0.18);
    synthHat(t + SIXTEENTH_SEC * 2, inBar === 3, 0.052 * energy, 0.22);
    if (t >= 8.0 && t <= 40.0) {
      synthHat(t + SIXTEENTH_SEC * 3, false, 0.025 * energy, -0.12);
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Shimmering Melodic Pluck Arpeggio (gives forward momentum)
// ---------------------------------------------------------------------------
function synthPluck(startSec, midi, gain = 0.11, pan = 0) {
  const freq = midiToFreq(midi);
  const startSample = Math.floor(startSec * SAMPLE_RATE);
  const len = Math.floor(0.32 * SAMPLE_RATE);
  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 10.5);
    const v =
      (Math.sin(TWO_PI * freq * t) +
        Math.sin(TWO_PI * freq * 2 * t) * 0.35 * Math.exp(-t * 16) +
        Math.sin(TWO_PI * freq * 3 * t) * 0.12 * Math.exp(-t * 24)) *
      env *
      gain;
    addMonoPanned(startSample + i, v, pan);
  }
}

function synthArp() {
  const pattern = [0, 2, 4, 2, 1, 3, 4, 3];
  const stepSec = SIXTEENTH_SEC * 2; // 8th notes
  const totalSteps = Math.floor(44.5 / stepSec);
  for (let step = 10; step < totalSteps; step++) {
    const t = step * stepSec;
    const bar = Math.floor(t / BAR_SEC);
    const chord = CHORDS[bar % CHORDS.length];
    const idx = pattern[step % pattern.length];
    const midi = chord.notes[idx % chord.notes.length] + 12;
    const pan = Math.sin(step * 0.7) * 0.48;
    const gain = t >= 8.0 && t <= 32.0 ? 0.095 : 0.068;
    synthPluck(t, midi, gain, pan);
  }
}

// ---------------------------------------------------------------------------
// 5. Frame-Accurate UI Chimes & Transitions (DAG Completions & Beats)
// ---------------------------------------------------------------------------
function synthBell(startSec, notesMidi, gain = 0.11) {
  notesMidi.forEach((midi, idx) => {
    const t0 = startSec + idx * 0.065;
    const freq = midiToFreq(midi);
    const startSample = Math.floor(t0 * SAMPLE_RATE);
    const len = Math.floor(1.1 * SAMPLE_RATE);
    const pan = (idx - (notesMidi.length - 1) / 2) * 0.3;
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.005) * Math.exp(-t * 4.2);
      const v =
        (Math.sin(TWO_PI * freq * t) +
          Math.sin(TWO_PI * freq * 2 * t) * 0.25 * Math.exp(-t * 9)) *
        env *
        gain;
      addMonoPanned(startSample + i, v, pan);
    }
  });
}

function synthSfx() {
  // Intro -> Beat 1 transition chime (2.5s)
  synthBell(2.5, [62, 69, 74], 0.09);
  // Beat 2: Full DAG reveal (8.0s)
  synthBell(8.0, [62, 65, 69, 74], 0.085);
  // T1 & T2 parallel complete (~11.5s)
  synthBell(11.5, [69, 74, 76], 0.095);
  // Auto-rework redirect ping (~14.8s, descending two-tone alert -> route back)
  synthBell(14.8, [76, 70], 0.09);
  // T2 fix complete + T3 re-verify passes (~21.5s)
  synthBell(21.5, [74, 77, 81], 0.095);
  // T4 Reviewer & entire DAG complete (~25.5s)
  synthBell(25.5, [62, 69, 74, 81, 86], 0.11);
  // Outro chord bloom (44.5s)
  synthBell(44.5, [62, 69, 74, 76, 81], 0.105);
}

// ---------------------------------------------------------------------------
// 6. Simple Stereo Delay / Reverb Polish + Soft Limiter
// ---------------------------------------------------------------------------
function applyStereoDelay() {
  const delayL = Math.floor(0.375 * SAMPLE_RATE); // dotted 8th
  const delayR = Math.floor(0.25 * SAMPLE_RATE); // 8th
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    if (i >= delayL) left[i] += right[i - delayL] * 0.18;
    if (i >= delayR) right[i] += left[i - delayR] * 0.16;
  }
}

function masterAndWriteWav() {
  // Gentle fade-in (0.3s) and clean fade-out (45.5s -> 48.0s)
  const fadeInSamples = Math.floor(0.3 * SAMPLE_RATE);
  const fadeOutStart = Math.floor(45.5 * SAMPLE_RATE);
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    let gain = 1.0;
    if (i < fadeInSamples) gain *= i / fadeInSamples;
    if (i > fadeOutStart) {
      gain *= Math.max(0, (TOTAL_SAMPLES - i) / (TOTAL_SAMPLES - fadeOutStart));
    }
    // Soft tanh limiter so it's warm, loud, and zero-clipping
    left[i] = Math.tanh(left[i] * gain * 1.15) * 0.88;
    right[i] = Math.tanh(right[i] * gain * 1.15) * 0.88;
  }

  const dataBytes = TOTAL_SAMPLES * NUM_CHANNELS * (BITS_PER_SAMPLE / 8);
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(NUM_CHANNELS, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * NUM_CHANNELS * (BITS_PER_SAMPLE / 8), 28);
  buf.writeUInt16LE(NUM_CHANNELS * (BITS_PER_SAMPLE / 8), 32);
  buf.writeUInt16LE(BITS_PER_SAMPLE, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buf.writeInt16LE(Math.round(l * 32767), offset);
    buf.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, buf);
  console.log(
    `Generated soundtrack: ${OUT_PATH} (${(buf.length / 1024 / 1024).toFixed(2)} MB, ${TOTAL_SECONDS.toFixed(1)}s)`,
  );
}

synthPad();
synthBass();
synthDrums();
synthArp();
synthSfx();
applyStereoDelay();
masterAndWriteWav();
