/**
 * Apple / Linear-Caliber Tactile UI Foley & Cinematic SFX Library (48 kHz).
 *
 * Every SFX is synthesized natively at 48 kHz with zero aliasing, sculpted SVF filtering,
 * natural harmonic overtones, and clean stereo imaging.
 *
 * Supports all cue types defined in `promo/src/design/cues.json`.
 */

import {
  SAMPLE_RATE,
  TWO_PI,
  SVF,
  midiToFreq,
  addStereo,
  softClip,
  clamp,
} from "./dsp.mjs";

/**
 * Soft muted glass/marimba alert chime for Chaos phase (replaces harsh tritone beep).
 */
export function synthSoftAlert(dryL, dryR, wetL, wetR, timeSec, { midi = 69, pan = 0, amp = 0.16 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const dur = 0.24;
  const len = Math.round(dur * SAMPLE_RATE);
  const freq = midiToFreq(midi);

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const t = i / SAMPLE_RATE;
    // Soft mallet attack (2.5ms) + smooth woody/glass decay
    const env = Math.min(1, t / 0.0025) * Math.exp(-t * 16.5);
    const body = Math.sin(TWO_PI * freq * t);
    const fifth = 0.22 * Math.sin(TWO_PI * freq * 1.498 * t) * Math.exp(-t * 28);
    const glass = 0.14 * Math.sin(TWO_PI * freq * 2.756 * t) * Math.exp(-t * 45);
    const val = (body + fifth + glass) * env * amp;
    addStereo(dryL, dryR, idx, val * 0.85, pan);
    addStereo(wetL, wetR, idx, val * 0.35, pan);
  }
}

/**
 * Apple-grade tactile toggle click:
 * Layered 2ms crisp wood/glass micro-transient + warm 140 Hz body thump + tiny airy harmonic ping.
 */
export function synthTactileClick(dryL, dryR, wetL, wetR, timeSec, rng, { pan = 0.15, amp = 0.42 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const dur = 0.11;
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();
  let thumpPhase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const t = i / SAMPLE_RATE;

    // 1. Crisp 2ms mechanical/glass transient snap
    const snapEnv = Math.exp(-t * 680);
    const snapNoise = bp.process(rng() * 2 - 1, 3600, 1.8).band * snapEnv * 0.72;
    const snapTone = Math.sin(TWO_PI * 2450 * t) * Math.exp(-t * 480) * 0.38;

    // 2. Warm 140 Hz -> 95 Hz tactile switch body thump
    const thumpFreq = 95 + 65 * Math.exp(-t * 120);
    thumpPhase += (TWO_PI * thumpFreq) / SAMPLE_RATE;
    const thump = Math.sin(thumpPhase) * Math.min(1, t / 0.0012) * Math.exp(-t * 65) * 0.58;

    // 3. Subtle silky harmonic ping (resolving F5)
    const ping = Math.sin(TWO_PI * midiToFreq(77) * t) * Math.exp(-t * 38) * 0.16;

    const val = softClip((snapNoise + snapTone + thump + ping) * 1.25, 1.1) * amp;
    addStereo(dryL, dryR, idx, val, pan);
    addStereo(wetL, wetR, idx, (snapTone + ping) * amp * 0.45, pan);
  }
}

/**
 * Warm rolled harp/celesta bloom chord on Bliss entry (Fmaj9 rolled arpeggio).
 */
export function synthBloomHarp(dryL, dryR, wetL, wetR, timeSec, { midi = 65, amp = 0.22 } = {}) {
  // Rolled Fmaj9 voicing: F4, A4, C5, E5, G5, C6
  const offsets = [0, 4, 7, 11, 14, 19];
  const pans = [-0.45, -0.25, -0.05, 0.15, 0.32, 0.48];
  const timings = [0.0, 0.065, 0.135, 0.21, 0.29, 0.38];

  for (let n = 0; n < offsets.length; n++) {
    const noteMidi = midi + offsets[n];
    const freq = midiToFreq(noteMidi);
    const startIdx = Math.round((timeSec + timings[n]) * SAMPLE_RATE);
    const decaySec = 3.2 + n * 0.25;
    const len = Math.round(decaySec * SAMPLE_RATE);
    const noteAmp = amp * (0.95 - n * 0.06);

    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= dryL.length) continue;
      const t = i / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.008);
      const env = attack * Math.exp(-t / (decaySec * 0.32));

      // Warm harp/Rhodes tine harmonics
      const f1 = Math.sin(TWO_PI * freq * t);
      const f2 = 0.26 * Math.sin(TWO_PI * freq * 2 * t) * Math.exp(-t * 2.4);
      const f3 = 0.10 * Math.sin(TWO_PI * freq * 3 * t) * Math.exp(-t * 5.2);
      const pluck = 0.06 * Math.sin(TWO_PI * freq * 5 * t) * Math.exp(-t * 24);
      const val = (f1 + f2 + f3 + pluck) * env * noteAmp;

      addStereo(dryL, dryR, idx, val * 0.48, pans[n]);
      addStereo(wetL, wetR, idx, val * 0.85, pans[n]);
    }
  }
}

/**
 * Soft, humanized mechanical keystroke flurry for prompt typing.
 */
export function synthKeystrokeBurst(dryL, dryR, wetL, wetR, timeSec, rng, { count = 13, durationSec = 1.45, amp = 0.16 } = {}) {
  const baseStep = durationSec / count;
  for (let k = 0; k < count; k++) {
    const jitter = (rng() - 0.5) * 0.032;
    const kt = timeSec + k * baseStep + jitter;
    const startIdx = Math.round(kt * SAMPLE_RATE);
    const len = Math.round(0.032 * SAMPLE_RATE);
    const bp = new SVF();
    const vel = 0.65 + rng() * 0.5;
    const pan = -0.22 + (k / Math.max(1, count - 1)) * 0.44 + (rng() - 0.5) * 0.1;
    const pitch = 1900 + rng() * 900;

    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= dryL.length) continue;
      const t = i / SAMPLE_RATE;
      const click = bp.process(rng() * 2 - 1, pitch, 2.2).band * Math.exp(-t * 320);
      const thock = Math.sin(TWO_PI * (240 + rng() * 40) * t) * Math.exp(-t * 150) * 0.35;
      const val = (click + thock) * amp * vel;
      addStereo(dryL, dryR, idx, val * 0.88, pan);
      addStereo(wetL, wetR, idx, val * 0.18, pan);
    }
  }
}

/**
 * Silky upward filtered whoosh + soft harmonic resolve (for prompt send).
 */
export function synthSendWhoosh(dryL, dryR, wetL, wetR, timeSec, rng, { midi = 72, pan = 0, amp = 0.24 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const dur = 0.38;
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const p = i / len;
    const env = Math.sin(Math.PI * p) * Math.pow(1 - p * 0.35, 0.8);
    const cutoff = 520 + 3600 * Math.pow(p, 1.3);
    const air = bp.process(rng() * 2 - 1, cutoff, 2.0).band * env * amp * 0.65;
    const panPos = pan - 0.35 + p * 0.7;
    addStereo(dryL, dryR, idx, air * 0.65, panPos);
    addStereo(wetL, wetR, idx, air * 0.65, panPos);
  }

  // Soft harmonic confirmation ping at the crest of the whoosh
  synthBlissChime(dryL, dryR, wetL, wetR, timeSec + 0.08, { midi, pan, amp: amp * 0.58, decaySec: 1.8 });
}

/**
 * Soft, warm UI pop (for Captain reply appearance).
 */
export function synthSoftPop(dryL, dryR, wetL, wetR, timeSec, { midi = 74, pan = -0.15, amp = 0.19 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const dur = 0.12;
  const len = Math.round(dur * SAMPLE_RATE);
  const baseFreq = midiToFreq(midi) * 0.5;
  let phase = 0;

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const t = i / SAMPLE_RATE;
    const freq = baseFreq * (1 + 0.45 * (1 - Math.exp(-t * 70)));
    phase += (TWO_PI * freq) / SAMPLE_RATE;
    const env = Math.min(1, t / 0.0025) * Math.exp(-t * 36);
    const val = (Math.sin(phase) * 0.82 + Math.sin(phase * 2) * 0.18) * env * amp;
    addStereo(dryL, dryR, idx, val * 0.78, pan);
    addStereo(wetL, wetR, idx, val * 0.42, pan);
  }
}

/**
 * 3 staggered silky card spawn micro-taps (for workstream cards entering).
 */
export function synthCardStagger(dryL, dryR, wetL, wetR, timeSec, rng, { amp = 0.17 } = {}) {
  const cards = [
    { offset: 0.0, midi: 69, pan: -0.4 },
    { offset: 0.12, midi: 72, pan: 0.0 },
    { offset: 0.24, midi: 76, pan: 0.4 },
  ];
  for (const c of cards) {
    synthSoftPop(dryL, dryR, wetL, wetR, timeSec + c.offset, { midi: c.midi, pan: c.pan, amp });
    // Tiny airy brush
    const startIdx = Math.round((timeSec + c.offset) * SAMPLE_RATE);
    const len = Math.round(0.09 * SAMPLE_RATE);
    const bp = new SVF();
    for (let i = 0; i < len; i++) {
      const idx = startIdx + i;
      if (idx < 0 || idx >= dryL.length) continue;
      const p = i / len;
      const air = bp.process(rng() * 2 - 1, 1800 + p * 1800, 1.6).band * Math.sin(Math.PI * p) * amp * 0.28;
      addStereo(dryL, dryR, idx, air, c.pan);
    }
  }
}

/**
 * Warm crystalline bell / Rhodes harmonic chime (for workstream completions).
 */
export function synthBlissChime(dryL, dryR, wetL, wetR, timeSec, { midi = 76, pan = 0, amp = 0.22, decaySec = 2.4 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const len = Math.round(decaySec * SAMPLE_RATE);
  const freq = midiToFreq(midi);

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const t = i / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.008);
    const env = attack * Math.exp(-t / (decaySec * 0.33));
    const f1 = Math.sin(TWO_PI * freq * t);
    const f2 = 0.22 * Math.sin(TWO_PI * freq * 2.0 * t) * Math.exp(-t * 2.6);
    const f3 = 0.08 * Math.sin(TWO_PI * freq * 3.0 * t) * Math.exp(-t * 5.4);
    const sparkle = 0.04 * Math.sin(TWO_PI * freq * 4.0 * t) * Math.exp(-t * 14);
    const val = (f1 + f2 + f3 + sparkle) * env * amp;
    addStereo(dryL, dryR, idx, val * 0.55, pan);
    addStereo(wetL, wetR, idx, val * 0.82, pan);
  }
}

/**
 * Airy crystalline shimmer triad (for "Saved to memory").
 */
export function synthCrystalShimmer(dryL, dryR, wetL, wetR, timeSec, { midi = 88, pan = 0.15, amp = 0.16 } = {}) {
  const notes = [midi - 7, midi - 3, midi, midi + 4];
  for (let n = 0; n < notes.length; n++) {
    synthBlissChime(dryL, dryR, wetL, wetR, timeSec + n * 0.055, {
      midi: notes[n],
      pan: clamp(pan + (n - 1.5) * 0.22, -0.8, 0.8),
      amp: amp * (0.9 - n * 0.12),
      decaySec: 2.2 + n * 0.2,
    });
  }
}

/**
 * Luminous glass/silk wipe swell (for Simple vs Advanced split-screen wipe).
 */
export function synthGlassWipe(dryL, dryR, wetL, wetR, timeSec, rng, { midi = 76, amp = 0.25 } = {}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const dur = 0.72;
  const len = Math.round(dur * SAMPLE_RATE);
  const bp = new SVF();

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const p = i / len;
    const env = Math.sin(Math.PI * p);
    const cutoff = 650 + 4400 * Math.pow(env, 1.3);
    const air = bp.process(rng() * 2 - 1, cutoff, 2.2).band * env * amp * 0.62;
    const pan = -0.65 + p * 1.3;
    addStereo(dryL, dryR, idx, air * 0.55, pan);
    addStereo(wetL, wetR, idx, air * 0.75, pan);
  }

  // Luminous harmonic interval across the wipe
  synthBlissChime(dryL, dryR, wetL, wetR, timeSec + 0.05, { midi, pan: -0.35, amp: amp * 0.68, decaySec: 2.6 });
  synthBlissChime(dryL, dryR, wetL, wetR, timeSec + 0.18, { midi: midi + 3, pan: 0.35, amp: amp * 0.64, decaySec: 2.8 });
}

/**
 * Warm resolving Fmaj9 chord tail (for Outro CTA).
 */
export function synthOutroResolveChord(dryL, dryR, wetL, wetR, timeSec, { midi = 65, amp = 0.19 } = {}) {
  const voicing = [
    { offset: 0, dt: 0.0, pan: -0.35 },
    { offset: 7, dt: 0.07, pan: -0.1 },
    { offset: 11, dt: 0.14, pan: 0.15 },
    { offset: 14, dt: 0.21, pan: 0.35 },
    { offset: 16, dt: 0.28, pan: 0.0 },
  ];
  for (const v of voicing) {
    synthBlissChime(dryL, dryR, wetL, wetR, timeSec + v.dt, {
      midi: midi + v.offset,
      pan: v.pan,
      amp,
      decaySec: 4.0,
    });
  }
}

/**
 * Airy exhale breath swell during the Chaos -> Bliss silence window.
 */
export function synthBreathExhale(wetL, wetR, startSec, endSec, rng, amp = 0.085) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const endIdx = Math.min(wetL.length, Math.round(endSec * SAMPLE_RATE));
  const svf = new SVF();
  const span = Math.max(1, endIdx - startIdx);

  for (let i = startIdx; i < endIdx; i++) {
    const p = (i - startIdx) / span;
    const env = Math.sin(p * Math.PI) * amp;
    const cutoff = 700 + 1400 * p;
    const air = svf.process(rng() * 2 - 1, cutoff, 0.9).band * env;
    wetL[i] += air;
    wetR[i] += air * 0.96;
  }
}

/**
 * Dispatch all cue-sheet SFX entries for a composition cleanly into dry/wet SFX buses.
 * Returns an array of rendered cue event summaries for `cue-sheet.json`.
 */
export function renderCueSfx(dryL, dryR, wetL, wetR, cues, rng) {
  const rendered = [];
  for (const [name, cue] of Object.entries(cues || {})) {
    const { sec, frame, sfx, pan = 0, midi = 72 } = cue;
    if (!sfx || sfx === "none" || sfx === "breath_mute" || sfx === "hard_silence") {
      rendered.push({ name, sec, frame, sfx: sfx || "none" });
      continue;
    }
    switch (sfx) {
      case "soft_alert":
        synthSoftAlert(dryL, dryR, wetL, wetR, sec, { midi, pan });
        break;
      case "tactile_click":
        synthTactileClick(dryL, dryR, wetL, wetR, sec, rng, { pan });
        break;
      case "bloom_harp":
        synthBloomHarp(dryL, dryR, wetL, wetR, sec, { midi });
        break;
      case "keystroke_burst":
        synthKeystrokeBurst(dryL, dryR, wetL, wetR, sec, rng);
        break;
      case "send_whoosh":
        synthSendWhoosh(dryL, dryR, wetL, wetR, sec, rng, { midi, pan });
        break;
      case "soft_pop":
        synthSoftPop(dryL, dryR, wetL, wetR, sec, { midi, pan });
        break;
      case "card_stagger":
        synthCardStagger(dryL, dryR, wetL, wetR, sec, rng);
        break;
      case "bliss_chime":
        synthBlissChime(dryL, dryR, wetL, wetR, sec, { midi, pan });
        break;
      case "crystal_shimmer":
        synthCrystalShimmer(dryL, dryR, wetL, wetR, sec, { midi, pan });
        break;
      case "glass_wipe":
        synthGlassWipe(dryL, dryR, wetL, wetR, sec, rng, { midi });
        break;
      case "outro_resolve_chord":
        synthOutroResolveChord(dryL, dryR, wetL, wetR, sec, { midi });
        break;
      default:
        break;
    }
    rendered.push({ name, sec, frame, sfx, pan, midi });
  }
  return rendered;
}
