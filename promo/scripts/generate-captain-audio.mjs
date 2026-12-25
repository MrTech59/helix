/**
 * World-Class "Chaos -> Exhale -> Bliss" Audio & Sound-Design Engine (48 kHz)
 * for:
 *   1. `promo/public/audio/captain-bliss.wav`      (30.0s · 900f @ 30 FPS)
 *   2. `promo/public/audio/simple-vs-advanced.wav` (24.0s · 720f @ 30 FPS)
 *
 * Single Source of Truth: `promo/src/design/cues.json`
 * Mastering Target      : -14.0 LUFS (+/- 1.0 LU), <= -1.0 dBTP, 48 kHz 16-bit TPDF WAV
 * External Stems        : Automatically mixes optional stems in `promo/assets/stems/`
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
import { synthBreathExhale, renderCueSfx } from "./lib/sfx.mjs";
import { loadExternalMusicStem, mixStemWithSfxDucking } from "./lib/stems.mjs";
import { masterWithFfmpegEbuR128 } from "./lib/mastering.mjs";
import { loadCuesContract, buildBeatGrid, recordTrackCueSheet } from "./lib/cue-sheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIO_DIR = path.resolve(__dirname, "../public/audio");

// ---------------------------------------------------------------------------
// Warm Rhodes / Felt Piano Voice (Articulate Transients + Organic Decay)
// ---------------------------------------------------------------------------

function addRhodesNote(dryL, dryR, delayInL, delayInR, wetInL, wetInR, {
  timeSec,
  midi,
  velocity = 0.75,
  durSec = 2.4,
  pan = 0,
  amp = 0.14,
}) {
  const startIdx = Math.round(timeSec * SAMPLE_RATE);
  const len = Math.round(durSec * SAMPLE_RATE);
  const freq = midiToFreq(midi);
  const svf = new SVF();

  for (let i = 0; i < len; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= dryL.length) continue;
    const t = i / SAMPLE_RATE;

    // Soft felt hammer attack + natural exponential body decay
    const attack = Math.min(1, t / 0.006);
    const bodyEnv = attack * Math.exp(-t / (durSec * 0.34));
    const tineEnv = Math.exp(-t * 14.0) * velocity;

    // Fundamental + warm 2nd + bell-like 3rd + subtle Rhodes tine 7th partial
    const f1 = Math.sin(TWO_PI * freq * t);
    const f2 = 0.28 * Math.sin(TWO_PI * freq * 2.0 * t) * Math.exp(-t * 1.9);
    const f3 = 0.11 * Math.sin(TWO_PI * freq * 3.0 * t) * Math.exp(-t * 4.2);
    const tine = 0.08 * Math.sin(TWO_PI * freq * 7.0 * t) * tineEnv;

    const cutoff = 1200 + 2600 * velocity * Math.exp(-t * 4.5);
    const tone = svf.process(f1 + f2 + f3 + tine, cutoff, 0.75).low;
    const val = tone * bodyEnv * amp * (0.55 + 0.45 * velocity);

    addStereo(dryL, dryR, idx, val * 0.62, pan);
    addStereo(delayInL, delayInR, idx, val * 0.45, pan);
    addStereo(wetInL, wetInR, idx, val * 0.55, pan);
  }
}

// ---------------------------------------------------------------------------
// True Polyphonic Analog Pad Voice (Zero Pitch Glide!)
// ---------------------------------------------------------------------------

function renderPolyphonicPadChord(dryL, dryR, wetInL, wetInR, {
  startSec,
  sustainEndSec,
  releaseSec = 1.6,
  attackSec = 0.85,
  midiNotes,
  amp = 0.24,
  baseCutoff = 1180,
  trackEndSec,
}) {
  const startIdx = Math.round(startSec * SAMPLE_RATE);
  const totalEndSec = Math.min(trackEndSec, sustainEndSec + releaseSec);
  const endIdx = Math.min(dryL.length, Math.round(totalEndSec * SAMPLE_RATE));
  if (endIdx <= startIdx) return;

  const numVoices = midiNotes.length;
  const phasesL = new Float64Array(numVoices);
  const phasesR = new Float64Array(numVoices);
  const subPhases = new Float64Array(numVoices);
  const svfL = new SVF();
  const svfR = new SVF();

  // Spread initial phases slightly so onset is silky and never clicks
  for (let v = 0; v < numVoices; v++) {
    phasesL[v] = (v * 0.173) % 1;
    phasesR[v] = (v * 0.317 + 0.25) % 1;
    subPhases[v] = (v * 0.11) % 1;
  }

  for (let idx = startIdx; idx < endIdx; idx++) {
    const t = idx / SAMPLE_RATE;
    const localT = t - startSec;

    // Smooth cosine-shaped attack and release envelope
    let env = 1.0;
    if (localT < attackSec) {
      env = 0.5 - 0.5 * Math.cos((Math.PI * localT) / attackSec);
    }
    if (t > sustainEndSec) {
      const relFrac = clamp((t - sustainEndSec) / releaseSec, 0, 1);
      env *= 0.5 + 0.5 * Math.cos(Math.PI * relFrac);
    }
    // Gentle track-end fade
    const rem = trackEndSec - t;
    if (rem < 2.2) {
      env *= clamp(rem / 2.2, 0, 1) ** 1.3;
    }

    let sumL = 0;
    let sumR = 0;

    for (let v = 0; v < numVoices; v++) {
      const freq = midiToFreq(midiNotes[v]);
      const detune = (v - (numVoices - 1) * 0.5) * 0.0014;
      const dtL = (freq * (0.9983 + detune)) / SAMPLE_RATE;
      const dtR = (freq * (1.0017 - detune)) / SAMPLE_RATE;
      phasesL[v] = (phasesL[v] + dtL) % 1;
      phasesR[v] = (phasesR[v] + dtR) % 1;
      subPhases[v] = (subPhases[v] + freq / SAMPLE_RATE) % 1;

      const sL = Math.sin(TWO_PI * phasesL[v]);
      const sR = Math.sin(TWO_PI * phasesR[v]);
      const triL = triangleWave(phasesL[v]);
      const triR = triangleWave(phasesR[v]);
      const sawL = blepSaw(phasesL[v], dtL);
      const sawR = blepSaw(phasesR[v], dtR);

      // Rich analog Juno/Prophet timbre: warm sine + triangle + gentle PolyBLEP saw
      const w = v === 0 ? 0.28 : v === 1 ? 0.22 : 0.15;
      sumL += (sL * 0.52 + triL * 0.30 + sawL * 0.18) * w;
      sumR += (sR * 0.52 + triR * 0.30 + sawR * 0.18) * w;
    }

    // Slow, lush stereo-offset filter breathing
    const breathL = 0.5 + 0.5 * Math.sin(TWO_PI * 0.19 * t);
    const breathR = 0.5 + 0.5 * Math.sin(TWO_PI * 0.19 * t + 1.1);
    const pL = svfL.process(sumL, baseCutoff + breathL * 620, 0.85).low * env * amp;
    const pR = svfR.process(sumR, baseCutoff + 60 + breathR * 620, 0.85).low * env * amp;

    dryL[idx] += pL * 0.58;
    dryR[idx] += pR * 0.58;
    wetInL[idx] += pL * 0.72;
    wetInR[idx] += pR * 0.72;
  }
}

// ---------------------------------------------------------------------------
// Phase A: Sleek High-Craft Chaos Engine (132 BPM)
// ---------------------------------------------------------------------------

function renderChaosPhase(dryL, dryR, wetInL, wetInR, { chaosEndSec, bpmChaos, rng }) {
  const chaosSamples = Math.min(dryL.length, Math.round(chaosEndSec * SAMPLE_RATE));
  const beatSec = 60 / bpmChaos;
  const sixteenth = beatSec / 4;
  const svfBassL = new SVF();
  const svfBassR = new SVF();
  const svfRiser = new SVF();

  let subPhase = 0;
  let sawPhaseA = 0;
  let sawPhaseB = 0;
  let tensionPhase = 0;

  const d1Freq = midiToFreq(26); // D1 sub (36.7 Hz)
  const d2Freq = midiToFreq(38); // D2 bass (73.4 Hz)
  const eb2Freq = midiToFreq(39); // Eb2 subtle tension beat

  // Continuous PolyBLEP tension bass + rising bandpass swell
  for (let i = 0; i < chaosSamples; i++) {
    const t = i / SAMPLE_RATE;
    const progress = clamp(t / chaosEndSec, 0, 1);
    const fadeIn = Math.min(1, t / 0.06);
    const fadeOut = t > chaosEndSec - 0.045 ? clamp((chaosEndSec - t) / 0.045, 0, 1) : 1;
    const env = fadeIn * fadeOut;

    // 132 BPM tight syncopated pumping gate
    const gatePos = (t / (beatSec * 0.5)) % 1;
    const pump = 0.35 + 0.65 * Math.exp(-gatePos * 5.2);

    subPhase += (TWO_PI * d1Freq) / SAMPLE_RATE;
    const dtA = (d2Freq * 0.9965) / SAMPLE_RATE;
    const dtB = (d2Freq * 1.0035) / SAMPLE_RATE;
    const dtT = (eb2Freq * (1 + 0.002 * Math.sin(TWO_PI * 2.6 * t))) / SAMPLE_RATE;
    sawPhaseA = (sawPhaseA + dtA) % 1;
    sawPhaseB = (sawPhaseB + dtB) % 1;
    tensionPhase = (tensionPhase + dtT) % 1;

    const sawL = blepSaw(sawPhaseA, dtA) * 0.65 + blepSaw(tensionPhase, dtT) * (0.14 + 0.14 * progress);
    const sawR = blepSaw(sawPhaseB, dtB) * 0.65 + blepSaw(tensionPhase, dtT) * (0.14 + 0.14 * progress);

    const cutoff = 280 + 1850 * Math.pow(progress, 1.75) * pump;
    const bL = svfBassL.process(sawL, cutoff, 1.45).low;
    const bR = svfBassR.process(sawR, cutoff * 1.05, 1.45).low;
    const sub = Math.sin(subPhase) * 0.34 * pump;

    // Smooth rising bandpass tension riser (last 65% of Chaos)
    let riserL = 0;
    let riserR = 0;
    if (progress > 0.3) {
      const rProg = (progress - 0.3) / 0.7;
      const rNoise = rng() * 2 - 1;
      const rCut = 480 + 5400 * Math.pow(rProg, 2.2);
      const rSig = svfRiser.process(rNoise, rCut, 2.2).band * Math.pow(rProg, 1.9) * 0.22;
      const pan = Math.sin(t * 6.5) * 0.45;
      riserL = rSig * (1 - pan * 0.35);
      riserR = rSig * (1 + pan * 0.35);
    }

    dryL[i] += (sub * 1.25 + bL * 0.42 + riserL * 1.25) * env;
    dryR[i] += (sub * 1.25 + bR * 0.42 + riserR * 1.25) * env;
  }

  // Sculpted 132 BPM percussion: tight punchy kick, swung high-passed hats, woody rim clicks
  const totalSteps = Math.floor((chaosEndSec - 0.04) / sixteenth);
  for (let step = 0; step < totalSteps; step++) {
    // Subtle 14ms groove swing on off-16ths
    const swing = step % 2 === 1 ? 0.011 : 0;
    const t0 = step * sixteenth + swing;
    if (t0 >= chaosEndSec - 0.04) break;
    const progress = clamp(t0 / chaosEndSec, 0, 1);
    const startIdx = Math.round(t0 * SAMPLE_RATE);

    // Punchy tight kick (quarter notes + escalating 8ths in final 28% of Chaos)
    const isKick = step % 4 === 0 || (progress > 0.72 && step % 2 === 0);
    if (isKick) {
      const kLen = Math.round(0.16 * SAMPLE_RATE);
      let kPhase = 0;
      for (let j = 0; j < kLen; j++) {
        const idx = startIdx + j;
        if (idx >= chaosSamples) break;
        const kt = j / SAMPLE_RATE;
        const freq = 46 + 115 * Math.exp(-kt * 44) + 45 * Math.exp(-kt * 160);
        kPhase += (TWO_PI * freq) / SAMPLE_RATE;
        const body = Math.sin(kPhase) * Math.min(1, kt / 0.0018) * Math.exp(-kt * 14.5);
        const click = Math.sin(TWO_PI * 1850 * kt) * Math.exp(-kt * 260) * 0.22;
        const s = softClip((body + click) * 1.35, 1.2) * 0.50;
        dryL[idx] += s;
        dryR[idx] += s;
      }
    }

    // Crisp high-passed stereo hi-hat / shaker (zero harsh full-band white noise)
    const hpHat = new SVF();
    const bpHat = new SVF();
    const hatLen = Math.round(0.036 * SAMPLE_RATE);
    const vel = step % 4 === 2 ? 1.0 : step % 2 === 1 ? 0.62 : 0.38;
    const hatAmp = (0.08 + 0.07 * progress) * vel;
    const pan = step % 2 === 0 ? -0.26 : 0.28;
    for (let j = 0; j < hatLen; j++) {
      const idx = startIdx + j;
      if (idx >= chaosSamples) break;
      const ht = j / SAMPLE_RATE;
      const raw = rng() * 2 - 1;
      const filt = hpHat.process(raw, 7800, 0.85).high * 0.72 + bpHat.process(raw, 10800, 1.4).band * 0.35;
      const env = Math.min(1, ht / 0.0012) * Math.exp(-ht * 78);
      addStereo(dryL, dryR, idx, filt * env * hatAmp, pan);
    }

    // Tight woody rim / tech percussion on offbeat accents
    if (step % 8 === 3 || step % 8 === 6) {
      const rimLen = Math.round(0.045 * SAMPLE_RATE);
      const bpRim = new SVF();
      const rimPan = step % 8 === 3 ? -0.42 : 0.42;
      for (let j = 0; j < rimLen; j++) {
        const idx = startIdx + j;
        if (idx >= chaosSamples) break;
        const rt = j / SAMPLE_RATE;
        const tone = Math.sin(TWO_PI * 760 * rt) * Math.exp(-rt * 95) * 0.65;
        const snap = bpRim.process(rng() * 2 - 1, 2400, 2.5).band * Math.exp(-rt * 160) * 0.5;
        addStereo(dryL, dryR, idx, (tone + snap) * 0.16, rimPan);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Phase C: Lush Cinematic Bliss Engine (76 BPM — Tycho / Apple Launch Film)
// ---------------------------------------------------------------------------

function renderBlissPhase(dryL, dryR, delayInL, delayInR, wetInL, wetInR, {
  blissStartSec,
  durationSeconds,
  bpmBliss,
  confidentRanges = [],
  rng,
}) {
  const beatSec = 60 / bpmBliss; // ~0.7895s
  const barSec = beatSec * 4;    // ~3.1579s

  // Lush open major-9th harmonic progression: Fmaj9 -> Cmaj9 -> Am9 -> G6/9
  const progression = [
    { name: "Fmaj9", root: 29, pad: [41, 48, 52, 55, 57, 60], arp: [65, 69, 72, 76, 79, 76, 72, 69] }, // F1 root
    { name: "Cmaj9", root: 36, pad: [36, 43, 47, 50, 52, 55], arp: [64, 67, 71, 74, 76, 74, 71, 67] }, // C2 root
    { name: "Am9",   root: 33, pad: [45, 52, 55, 59, 60, 64], arp: [64, 67, 71, 72, 76, 72, 71, 67] }, // A1 root
    { name: "G6/9",  root: 31, pad: [43, 50, 52, 57, 59, 62], arp: [62, 67, 69, 71, 74, 71, 69, 67] }, // G1 root
  ];

  // 1. True Polyphonic Chord Pads (each chord rendered with independent overlap envelopes)
  let chordIndex = 0;
  for (let ct = blissStartSec; ct < durationSeconds - 0.8; ct += barSec) {
    const chord = progression[chordIndex % progression.length];
    const sustainEnd = Math.min(durationSeconds - 0.6, ct + barSec);
    renderPolyphonicPadChord(dryL, dryR, wetInL, wetInR, {
      startSec: ct,
      sustainEndSec: sustainEnd,
      attackSec: chordIndex === 0 ? 0.95 : 0.72,
      releaseSec: 1.55,
      midiNotes: chord.pad,
      amp: 0.25,
      baseCutoff: 1120,
      trackEndSec: durationSeconds,
    });
    chordIndex++;
  }

  // 2. Warm Harmonic Sub-Bass following exact chord roots (F1 -> C2 -> A1 -> G1)
  //    with gentle sidechain breathing against the soft 76 BPM felt kick
  const blissStartIdx = Math.round(blissStartSec * SAMPLE_RATE);
  let subPhase = 0;
  let smoothFreq = midiToFreq(progression[0].root);

  for (let i = blissStartIdx; i < dryL.length; i++) {
    const t = i / SAMPLE_RATE;
    const bt = t - blissStartSec;
    const rem = durationSeconds - t;

    const cIdx = Math.floor(bt / barSec) % progression.length;
    const targetFreq = midiToFreq(progression[cIdx].root);
    // Smooth 35ms exponential portamento so root changes never click
    smoothFreq += (targetFreq - smoothFreq) * 0.00075;
    subPhase += (TWO_PI * smoothFreq) / SAMPLE_RATE;

    const fadeIn = Math.min(1, bt / 1.1);
    const fadeOut = rem < 2.6 ? clamp(rem / 2.6, 0, 1) ** 1.4 : 1.0;

    // Gentle sidechain breathing on beats 1 & 3 (every 2 beats)
    const twoBeatPos = (bt % (beatSec * 2)) / (beatSec * 2);
    const sidechain = 1.0 - 0.38 * Math.exp(-twoBeatPos * 10.5);

    // Pure warm sub + subtle 2nd harmonic warmth for phone/laptop speaker translation
    const warmSub = Math.sin(subPhase) * 0.82 + Math.sin(subPhase * 2) * 0.18;
    const val = softClip(warmSub * 1.15, 1.1) * 0.24 * fadeIn * fadeOut * sidechain;

    dryL[i] += val;
    dryR[i] += val;
  }

  // 3. Soft Muted Felt Kick / Heartbeat (76 BPM, properly pitch-enveloped, zero clicks)
  const totalBlissBeats = Math.floor((durationSeconds - 2.4 - blissStartSec) / beatSec);
  for (let b = 0; b < totalBlissBeats; b++) {
    const kt0 = blissStartSec + b * beatSec;
    const isDownbeat = b % 2 === 0;
    if (!isDownbeat) continue;
    const kStart = Math.round(kt0 * SAMPLE_RATE);
    const kLen = Math.round(0.28 * SAMPLE_RATE);
    const kAmp = b === 0 ? 0.14 : 0.22;
    let kPhase = 0;

    for (let j = 0; j < kLen; j++) {
      const idx = kStart + j;
      if (idx >= dryL.length) break;
      const kt = j / SAMPLE_RATE;
      const freq = 44 + 48 * Math.exp(-kt * 26);
      kPhase += (TWO_PI * freq) / SAMPLE_RATE;
      // Smooth 5ms felt attack -> warm natural decay
      const env = Math.min(1, kt / 0.005) * Math.exp(-kt * 9.5);
      const val = Math.sin(kPhase) * env * kAmp;
      dryL[idx] += val;
      dryR[idx] += val;
    }
  }

  // 4. Expressive Warm Rhodes / Felt Piano Humanized Phrasing (synced to chords & 76 BPM)
  //    Spacious, musical phrasing with velocity contours & stereo ping-pong delay
  const phraseSteps = [0, 1.5, 2.5, 4.0, 5.5, 6.5, 7.5]; // syncopated 8th-note grid per bar
  const totalBars = Math.ceil((durationSeconds - 2.5 - blissStartSec) / barSec);
  let noteCounter = 0;
  for (let bar = 0; bar < totalBars; bar++) {
    const chord = progression[bar % progression.length];
    const barStart = blissStartSec + bar * barSec;
    for (let s = 0; s < phraseSteps.length; s++) {
      const humanOffset = (rng() - 0.5) * 0.016; // +/- 8ms human feel
      const nt = barStart + phraseSteps[s] * (beatSec * 0.5) + humanOffset;
      if (nt < blissStartSec + 0.45 || nt > durationSeconds - 2.4) continue;

      const midi = chord.arp[(s + bar * 2) % chord.arp.length];
      // Musical phrase velocity swell
      const vel = clamp(0.55 + 0.32 * Math.sin((s / phraseSteps.length) * Math.PI) + (rng() - 0.5) * 0.1, 0.35, 0.95);
      const pan = Math.sin(noteCounter * 0.95) * 0.48;

      addRhodesNote(dryL, dryR, delayInL, delayInR, wetInL, wetInR, {
        timeSec: nt,
        midi,
        velocity: vel,
        durSec: 2.3,
        pan,
        amp: 0.135,
      });
      noteCounter++;
    }
  }

  // 5. Confident Subtle 8th-Note Pluck Pulse during Advanced Peek / Split Compare
  for (const [rangeStart, rangeEnd] of confidentRanges) {
    const eighth = beatSec * 0.5;
    let pStep = 0;
    for (let pt = rangeStart; pt < rangeEnd - 0.05; pt += eighth) {
      const prog = clamp((pt - rangeStart) / Math.max(0.1, rangeEnd - rangeStart), 0, 1);
      const env = Math.sin(prog * Math.PI);
      const cIdx = Math.floor((pt - blissStartSec) / barSec) % progression.length;
      const chord = progression[Math.max(0, cIdx)];
      const midi = chord.arp[pStep % 4] + (pStep % 2 === 1 ? 12 : 0);
      addRhodesNote(dryL, dryR, delayInL, delayInR, wetInL, wetInR, {
        timeSec: pt,
        midi,
        velocity: 0.5 + 0.3 * env,
        durSec: 0.65,
        pan: pStep % 2 === 0 ? -0.32 : 0.32,
        amp: 0.075 * env,
      });
      pStep++;
    }
  }
}

// ---------------------------------------------------------------------------
// Full Track Orchestrator (Procedural or External Stem + SFX + EBU R128 Master)
// ---------------------------------------------------------------------------

function generateChaosToBlissTrack(trackKey, comp, contract, seed) {
  const t0 = Date.now();
  const rng = createRng(seed);
  const totalSeconds = comp.durationSeconds;
  const totalSamples = Math.round(totalSeconds * SAMPLE_RATE);
  const outPath = path.join(AUDIO_DIR, path.basename(comp.audioFile));
  const trackId = path.basename(comp.audioFile, ".wav");

  const chaosEndSec = comp.cues.chaosEnd.sec;
  const blissStartSec = comp.cues.blissBloom.sec;
  const bpmChaos = comp.bpmChaos;
  const bpmBliss = comp.bpmBliss;

  // Confident momentum ranges (Advanced Peek or Split Compare)
  const confidentRanges = [];
  for (const sec of comp.sections || []) {
    if (sec.mood === "confident") {
      confidentRanges.push([sec.startSec, sec.endSec]);
    }
  }

  // Always synthesize frame-accurate SFX bus first (shared by both procedural & stem paths)
  const sfxDryL = new Float32Array(totalSamples);
  const sfxDryR = new Float32Array(totalSamples);
  const sfxWetL = new Float32Array(totalSamples);
  const sfxWetR = new Float32Array(totalSamples);
  synthBreathExhale(sfxWetL, sfxWetR, chaosEndSec, blissStartSec, rng, 0.075);
  const renderedCues = renderCueSfx(sfxDryL, sfxDryR, sfxWetL, sfxWetR, comp.cues, rng);

  // Check for optional external studio/AI stem drop-in
  const externalStem = loadExternalMusicStem({
    trackId,
    totalSamples,
    silenceWindows: [[chaosEndSec, blissStartSec]],
    chaosEndSec,
    blissStartSec,
  });

  let premasterL;
  let premasterR;
  let musicSource = "procedural";
  let stemFiles = [];

  const reverb = new HadamardShimmerReverb({
    dampingHz: 4200,
    shimmerAmount: 0.19,
    modDepthSamples: 6.5,
  });

  if (externalStem) {
    musicSource = "external-stem";
    stemFiles = externalStem.sources;

    // Run SFX wet send through Hadamard shimmer reverb, then duck music stem under SFX
    const sfxBusL = new Float32Array(totalSamples);
    const sfxBusR = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const [rL, rR] = reverb.process(sfxWetL[i], sfxWetR[i], 0.76);
      sfxBusL[i] = sfxDryL[i] + rL * 0.72;
      sfxBusR[i] = sfxDryR[i] + rR * 0.72;
    }
    const mixed = mixStemWithSfxDucking(externalStem.left, externalStem.right, sfxBusL, sfxBusR);
    premasterL = mixed.left;
    premasterR = mixed.right;
  } else {
    const dryL = new Float32Array(totalSamples);
    const dryR = new Float32Array(totalSamples);
    const delayInL = new Float32Array(totalSamples);
    const delayInR = new Float32Array(totalSamples);
    const wetInL = new Float32Array(totalSamples);
    const wetInR = new Float32Array(totalSamples);

    renderChaosPhase(dryL, dryR, wetInL, wetInR, { chaosEndSec, bpmChaos, rng });
    renderBlissPhase(dryL, dryR, delayInL, delayInR, wetInL, wetInR, {
      blissStartSec,
      durationSeconds: totalSeconds,
      bpmBliss,
      confidentRanges,
      rng,
    });

    // Combine procedural music + cue SFX buses
    for (let i = 0; i < totalSamples; i++) {
      dryL[i] += sfxDryL[i];
      dryR[i] += sfxDryR[i];
      wetInL[i] += sfxWetL[i];
      wetInR[i] += sfxWetR[i];
    }

    // Dotted-8th / quarter stereo ping-pong delay at Bliss tempo (76 BPM)
    const blissBeatSec = 60 / bpmBliss;
    const pingPong = new StereoPingPongDelay(blissBeatSec * 0.75, blissBeatSec * 0.5);
    const glue = new BusCompressor({
      thresholdDb: -10,
      ratio: 1.6,
      attackMs: 22,
      releaseMs: 160,
      makeupDb: 0.5,
    });

    premasterL = new Float32Array(totalSamples);
    premasterR = new Float32Array(totalSamples);

    const chaosEndIdx = Math.round(chaosEndSec * SAMPLE_RATE);
    const blissStartIdx = Math.round(blissStartSec * SAMPLE_RATE);
    const outroStartSec = comp.cues.outroStart?.sec ?? totalSeconds - 4.5;

    for (let i = 0; i < totalSamples; i++) {
      const t = i / SAMPLE_RATE;
      const [dL, dR] = pingPong.process(delayInL[i], delayInR[i], 0.34);
      // Keep reverb feedback tight during Chaos and lush during Bliss
      const revFb = i < chaosEndIdx ? 0.48 : i < blissStartIdx ? 0.62 : 0.80;
      const [rL, rR] = reverb.process(wetInL[i] + dL * 0.35, wetInR[i] + dR * 0.35, revFb);

      // Musical macro-dynamics contour for expressive Chaos -> Exhale -> Bliss contrast (LRA 5-8 LU):
      // Chaos is intense (1.15), Bliss bloom opens in an intimate hush (0.52 -> 0.88),
      // Orchestrate/Split swells warmly (0.88), Outro gently resolves down (0.85 -> 0.42).
      let macroGain = 1.0;
      if (t < chaosEndSec) {
        macroGain = 1.24;
      } else if (t >= blissStartSec && t < blissStartSec + 5.0) {
        const bp = (t - blissStartSec) / 5.0;
        macroGain = 0.45 + 0.41 * (bp * bp);
      } else if (t >= blissStartSec + 5.0 && t < outroStartSec) {
        macroGain = 0.88;
      } else if (t >= outroStartSec) {
        const op = clamp((t - outroStartSec) / Math.max(0.5, totalSeconds - outroStartSec), 0, 1);
        macroGain = 0.82 - 0.44 * op;
      }

      const mixL = (dryL[i] + dL * 0.42 + rL * 0.78) * macroGain;
      const mixR = (dryR[i] + dR * 0.42 + rR * 0.78) * macroGain;
      const [gL, gR] = glue.process(mixL, mixR);
      premasterL[i] = gL;
      premasterR[i] = gR;
    }
  }

  // Smooth 35ms tail fade-out for zero end-click
  const endFade = Math.round(0.035 * SAMPLE_RATE);
  for (let i = 0; i < endFade; i++) {
    const idx = totalSamples - 1 - i;
    const g = i / endFade;
    premasterL[idx] *= g;
    premasterR[idx] *= g;
  }

  // Two-pass FFmpeg EBU R128 mastering + automated ffprobe/ebur128/astats verification
  const metrics = masterWithFfmpegEbuR128({
    left: premasterL,
    right: premasterR,
    outPath,
    durationSeconds: totalSeconds,
    audioSpec: contract.audioSpec,
  });

  // Emit deterministic beat grid + cue sheet + mastering telemetry
  const beats = [
    ...buildBeatGrid({ startSec: 0, endSec: chaosEndSec, bpm: bpmChaos, fps: contract.fps, phaseName: "chaos" }),
    ...buildBeatGrid({ startSec: blissStartSec, endSec: totalSeconds, bpm: bpmBliss, fps: contract.fps, phaseName: "bliss" }),
  ];

  recordTrackCueSheet(
    trackKey,
    {
      audioFile: comp.audioFile,
      durationSeconds: comp.durationSeconds,
      durationFrames: comp.durationFrames,
      bpmChaos,
      bpmBliss,
      key: comp.key,
      musicSource,
      stemFiles,
      sections: comp.sections,
      cues: renderedCues,
      beats,
      mastering: metrics,
    },
    contract
  );

  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  console.log(
    `[audio] Mastered ${path.basename(outPath)} (${metrics.durationSec.toFixed(2)}s, ${(metrics.fileSizeBytes / 1024).toFixed(0)} KB, ${musicSource}) ` +
      `| I=${metrics.integratedLufs.toFixed(1)} LUFS | TP=${metrics.truePeakDbtp.toFixed(1)} dBTP | LRA=${metrics.lraLu.toFixed(1)} LU (${elapsed}s)`
  );
}

function main() {
  const contract = loadCuesContract();
  generateChaosToBlissTrack("captainBliss", contract.compositions.captainBliss, contract, 20261225);
  generateChaosToBlissTrack("simpleVsAdvanced", contract.compositions.simpleVsAdvanced, contract, 20261226);
}

main();
