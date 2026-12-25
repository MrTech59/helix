/**
 * Shared 48 kHz Studio DSP Library for Helix Promo Audio Engine.
 *
 * Provides:
 *  - Deterministic Mulberry32 PRNG (zero Math.random)
 *  - PolyBLEP anti-aliased oscillators (saw, pulse, triangle)
 *  - 2-pole Chamberlin State-Variable Filter (SVF) & Biquad EQ
 *  - 8-line Hadamard FDN Diffused Shimmer Reverb with series allpass diffusers,
 *    gentle LFO chorus modulation, and high-passed +1 octave shimmer send
 *  - Stereo Ping-Pong Delay & Gentle RMS Bus Glue Compressor
 *  - 32-bit float & TPDF-dithered 16-bit PCM WAV encoders
 */

import fs from "node:fs";
import path from "node:path";

export const SAMPLE_RATE = 48000;
export const TWO_PI = Math.PI * 2;

export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function softClip(x, drive = 1.0) {
  if (drive <= 0.001) return x;
  return Math.tanh(x * drive) / Math.tanh(drive);
}

/** PolyBLEP anti-aliasing residual for saw/square oscillators. */
export function polyBlep(t, dt) {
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

export function blepSaw(phase, dt) {
  let v = 2 * phase - 1;
  v -= polyBlep(phase, dt);
  return v;
}

export function blepPulse(phase, dt, pw = 0.5) {
  let v = phase < pw ? 1 : -1;
  v += polyBlep(phase, dt);
  let p2 = phase - pw;
  if (p2 < 0) p2 += 1;
  v -= polyBlep(p2, dt);
  return v;
}

export function triangleWave(phase) {
  return 1 - 4 * Math.abs(phase - 0.5);
}

/** State-variable 2-pole filter (Chamberlin SVF) with stability clamping. */
export class SVF {
  constructor(sampleRate = SAMPLE_RATE) {
    this.sr = sampleRate;
    this.low = 0;
    this.band = 0;
  }
  reset() {
    this.low = 0;
    this.band = 0;
  }
  process(input, cutoffHz, q = 0.707) {
    const fc = clamp(cutoffHz, 20, this.sr * 0.42);
    const f = 2 * Math.sin((Math.PI * fc) / this.sr);
    const damp = clamp(1 / Math.max(0.5, q), 0.14, 2.0);
    const high = input - this.low - damp * this.band;
    this.band += f * high;
    this.low += f * this.band;
    return { low: this.low, band: this.band, high };
  }
}

/** One-pole damping filter (used inside reverb feedback paths). */
export class OnePoleLP {
  constructor(cutoffHz, sampleRate = SAMPLE_RATE) {
    this.sr = sampleRate;
    this.y = 0;
    this.setCutoff(cutoffHz);
  }
  setCutoff(hz) {
    const fc = clamp(hz, 30, this.sr * 0.45);
    const x = Math.exp((-TWO_PI * fc) / this.sr);
    this.a = 1 - x;
    this.b = x;
  }
  process(x) {
    this.y = this.a * x + this.b * this.y;
    return this.y;
  }
}

/** Schroeder Allpass Diffuser for silky, non-metallic reverb onset. */
class AllpassDiffuser {
  constructor(delaySamples, feedback = 0.52) {
    this.buf = new Float32Array(delaySamples);
    this.idx = 0;
    this.g = feedback;
  }
  process(x) {
    const d = this.buf[this.idx];
    const v = x - this.g * d;
    this.buf[this.idx] = v;
    this.idx = (this.idx + 1) % this.buf.length;
    return d + this.g * v;
  }
}

/**
 * 8-line Hadamard FDN Diffused Shimmer Reverb (48 kHz native).
 *
 * Features:
 *  - 2 series allpass diffusers per channel for lush, dense onset (zero metallic ringing)
 *  - 8 mutually prime delay lines with gentle sinusoidal LFO chorus modulation
 *  - Orthogonal 8x8 Hadamard feedback matrix for smooth exponential tail decay
 *  - Per-line low-pass damping + subtle +1 octave pitch-shifted shimmer send (>800 Hz)
 */
export class HadamardShimmerReverb {
  constructor({
    sampleRate = SAMPLE_RATE,
    dampingHz = 4200,
    shimmerAmount = 0.18,
    modDepthSamples = 6.5,
  } = {}) {
    this.sr = sampleRate;
    this.shimmerAmount = shimmerAmount;
    this.modDepth = modDepthSamples;

    // 2 series allpass diffusers per stereo side (mutually prime at 48 kHz)
    this.apL1 = new AllpassDiffuser(223, 0.54);
    this.apL2 = new AllpassDiffuser(541, 0.48);
    this.apR1 = new AllpassDiffuser(251, 0.54);
    this.apR2 = new AllpassDiffuser(577, 0.48);

    // 8 mutually prime delay lengths (~28ms to ~79ms at 48 kHz)
    const baseLengths = [1361, 1699, 2029, 2381, 2749, 3109, 3467, 3823];
    const maxExtra = Math.ceil(modDepthSamples) + 4;
    this.lines = baseLengths.map((len) => new Float32Array(len + maxExtra));
    this.baseLengths = baseLengths;
    this.writeIdx = new Int32Array(8);
    this.lps = baseLengths.map((_, i) => new OnePoleLP(dampingHz * (0.88 + 0.03 * i), sampleRate));

    // Distinct slow LFO rates for silky chorus movement inside the tail
    this.lfoRates = [0.23, 0.31, 0.37, 0.41, 0.29, 0.35, 0.43, 0.27];
    this.lfoPhases = new Float64Array([0, 0.8, 1.7, 2.5, 3.4, 4.2, 5.1, 5.9]);

    // Dual-tap granular octave-up (+12st) shimmer pitch shifter (Hann-windowed 60ms grains)
    this.shimmerBufLen = Math.round(0.064 * sampleRate); // 3072 samples
    this.shimmerBufL = new Float32Array(this.shimmerBufLen);
    this.shimmerBufR = new Float32Array(this.shimmerBufLen);
    this.shimmerWrite = 0;
    this.shimmerPhaseA = 0;
    this.shimmerPhaseB = 0.5;
    this.shimmerHpL = new SVF(sampleRate);
    this.shimmerHpR = new SVF(sampleRate);
    this.shimmerLpL = new OnePoleLP(6800, sampleRate);
    this.shimmerLpR = new OnePoleLP(6800, sampleRate);

    this._taps = new Float64Array(8);
    this._mixed = new Float64Array(8);
  }

  _readLinear(buf, readPos) {
    const n = buf.length;
    let p = readPos % n;
    if (p < 0) p += n;
    const i0 = Math.floor(p);
    const i1 = (i0 + 1) % n;
    const frac = p - i0;
    return buf[i0] * (1 - frac) + buf[i1] * frac;
  }

  _processShimmer(inL, inR) {
    const N = this.shimmerBufLen;
    this.shimmerBufL[this.shimmerWrite] = inL;
    this.shimmerBufR[this.shimmerWrite] = inR;

    // Reading at 2x speed advances relative delay by -1 sample per output sample (octave up)
    const phaseInc = 1.0 / N;
    this.shimmerPhaseA = (this.shimmerPhaseA + phaseInc) % 1;
    this.shimmerPhaseB = (this.shimmerPhaseB + phaseInc) % 1;

    const wA = 0.5 - 0.5 * Math.cos(TWO_PI * this.shimmerPhaseA);
    const wB = 0.5 - 0.5 * Math.cos(TWO_PI * this.shimmerPhaseB);

    const posA = this.shimmerWrite - this.shimmerPhaseA * N;
    const posB = this.shimmerWrite - this.shimmerPhaseB * N;

    const sL = this._readLinear(this.shimmerBufL, posA) * wA + this._readLinear(this.shimmerBufL, posB) * wB;
    const sR = this._readLinear(this.shimmerBufR, posA) * wA + this._readLinear(this.shimmerBufR, posB) * wB;

    this.shimmerWrite = (this.shimmerWrite + 1) % N;

    // Band-limit shimmer (>800 Hz, <6.8 kHz) so it stays ethereal, never muddy or harsh
    const hpL = this.shimmerHpL.process(sL, 820, 0.707).high;
    const hpR = this.shimmerHpR.process(sR, 820, 0.707).high;
    return [this.shimmerLpL.process(hpL), this.shimmerLpR.process(hpR)];
  }

  process(inL, inR, feedback = 0.78) {
    const diffL = this.apL2.process(this.apL1.process(inL));
    const diffR = this.apR2.process(this.apR1.process(inR));

    const taps = this._taps;
    for (let i = 0; i < 8; i++) {
      const line = this.lines[i];
      const w = this.writeIdx[i];
      this.lfoPhases[i] = (this.lfoPhases[i] + (TWO_PI * this.lfoRates[i]) / this.sr) % TWO_PI;
      const mod = Math.sin(this.lfoPhases[i]) * this.modDepth;
      const delay = this.baseLengths[i] + mod;
      const rawTap = this._readLinear(line, w - delay);
      taps[i] = this.lps[i].process(rawTap);
    }

    // Fast 8x8 Walsh-Hadamard transform (normalized by 1/sqrt(8) = 0.35355339)
    const a0 = taps[0] + taps[1], a1 = taps[0] - taps[1];
    const a2 = taps[2] + taps[3], a3 = taps[2] - taps[3];
    const a4 = taps[4] + taps[5], a5 = taps[4] - taps[5];
    const a6 = taps[6] + taps[7], a7 = taps[6] - taps[7];

    const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
    const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;

    const norm = 0.35355339059327373 * feedback;
    const m = this._mixed;
    m[0] = (b0 + b4) * norm;
    m[1] = (b1 + b5) * norm;
    m[2] = (b2 + b6) * norm;
    m[3] = (b3 + b7) * norm;
    m[4] = (b0 - b4) * norm;
    m[5] = (b1 - b5) * norm;
    m[6] = (b2 - b6) * norm;
    m[7] = (b3 - b7) * norm;

    // Stereo output tap sum (decorrelated signs for wide enveloping hall)
    const outL = (taps[0] + taps[2] - taps[4] + taps[6]) * 0.32;
    const outR = (taps[1] - taps[3] + taps[5] + taps[7]) * 0.32;

    // Optional +1 octave shimmer fed softly back into the FDN
    let shL = 0;
    let shR = 0;
    if (this.shimmerAmount > 0.001) {
      [shL, shR] = this._processShimmer(outL, outR);
      shL *= this.shimmerAmount;
      shR *= this.shimmerAmount;
    }

    for (let i = 0; i < 8; i++) {
      const line = this.lines[i];
      const w = this.writeIdx[i];
      const inj = i % 2 === 0 ? diffL * 0.35 + shL : diffR * 0.35 + shR;
      line[w] = m[i] + inj;
      this.writeIdx[i] = (w + 1) % line.length;
    }

    return [outL + shL * 0.45, outR + shR * 0.45];
  }
}

/** Stereo Ping-Pong Delay with high-pass & low-pass feedback coloration. */
export class StereoPingPongDelay {
  constructor(delaySecL = 0.3947, delaySecR = 0.2632, sampleRate = SAMPLE_RATE) {
    this.lenL = Math.max(1, Math.round(delaySecL * sampleRate));
    this.lenR = Math.max(1, Math.round(delaySecR * sampleRate));
    this.bufL = new Float32Array(this.lenL);
    this.bufR = new Float32Array(this.lenR);
    this.idxL = 0;
    this.idxR = 0;
    this.lpL = new OnePoleLP(3400, sampleRate);
    this.lpR = new OnePoleLP(3200, sampleRate);
  }
  process(inL, inR, feedback = 0.34) {
    const tapL = this.lpL.process(this.bufL[this.idxL]);
    const tapR = this.lpR.process(this.bufR[this.idxR]);
    this.bufL[this.idxL] = inL + tapR * feedback;
    this.bufR[this.idxR] = inR + tapL * feedback;
    this.idxL = (this.idxL + 1) % this.lenL;
    this.idxR = (this.idxR + 1) % this.lenR;
    return [tapL, tapR];
  }
}

/** Gentle stereo RMS bus glue compressor (musical, transparent). */
export class BusCompressor {
  constructor({
    thresholdDb = -16,
    ratio = 2.2,
    attackMs = 15,
    releaseMs = 140,
    makeupDb = 1.5,
    sampleRate = SAMPLE_RATE,
  } = {}) {
    this.thresholdDb = thresholdDb;
    this.ratio = ratio;
    this.attackCoeff = Math.exp(-1 / ((attackMs * 0.001) * sampleRate));
    this.releaseCoeff = Math.exp(-1 / ((releaseMs * 0.001) * sampleRate));
    this.makeup = Math.pow(10, makeupDb / 20);
    this.env = 0;
  }
  process(inL, inR) {
    const det = Math.max(Math.abs(inL), Math.abs(inR));
    if (det > this.env) {
      this.env = this.attackCoeff * this.env + (1 - this.attackCoeff) * det;
    } else {
      this.env = this.releaseCoeff * this.env + (1 - this.releaseCoeff) * det;
    }
    const envDb = 20 * Math.log10(Math.max(this.env, 1e-6));
    let grDb = 0;
    if (envDb > this.thresholdDb) {
      grDb = (this.thresholdDb - envDb) * (1 - 1 / this.ratio);
    }
    const gain = Math.pow(10, grDb / 20) * this.makeup;
    return [inL * gain, inR * gain];
  }
}

/** Equal-power stereo panner (-1 = hard left, 0 = center, +1 = hard right). */
export function addStereo(bufL, bufR, idx, monoSample, pan = 0) {
  if (idx < 0 || idx >= bufL.length) return;
  const angle = (clamp(pan, -1, 1) + 1) * (Math.PI / 4);
  bufL[idx] += monoSample * Math.cos(angle);
  bufR[idx] += monoSample * Math.sin(angle);
}

/** Write 32-bit IEEE float Stereo WAV (ideal intermediate format for FFmpeg mastering). */
export function writeWavFloat32(filePath, left, right, sampleRate = SAMPLE_RATE) {
  const numSamples = left.length;
  const bytesPerSample = 4;
  const blockAlign = 2 * bytesPerSample;
  const dataBytes = numSamples * blockAlign;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(3, 20); // IEEE Float
  buf.writeUInt16LE(2, 22); // Stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * blockAlign, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(32, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    buf.writeFloatLE(left[i], offset);
    buf.writeFloatLE(right[i], offset + 4);
    offset += 8;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
  return buf.length;
}

/** Write TPDF-dithered 16-bit PCM Stereo WAV. */
export function writeWavStereo16Dithered(filePath, left, right, sampleRate = SAMPLE_RATE, seed = 99991) {
  const rng = createRng(seed);
  const numSamples = left.length;
  const dataBytes = numSamples * 4;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // Stereo
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const dL = (rng() - rng()) / 32768;
    const dR = (rng() - rng()) / 32768;
    const sL = clamp(Math.round((left[i] + dL) * 32767), -32768, 32767);
    const sR = clamp(Math.round((right[i] + dR) * 32767), -32768, 32767);
    buf.writeInt16LE(sL, offset);
    buf.writeInt16LE(sR, offset + 2);
    offset += 4;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
  return buf.length;
}
