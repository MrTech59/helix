/**
 * Optional External Studio / AI Music Stem Drop-In Mixer (48 kHz).
 *
 * Allows dropping in external studio stems or AI-generated music tracks into
 * `promo/assets/stems/` while automatically preserving:
 *  - Exact 48 kHz stereo alignment to `cues.json` duration
 *  - Section-aware silence/exhale gates (Chaos->Exhale->Bliss or Pre-Drop silence)
 *  - Dynamic SFX-driven ducking so frame-accurate UI foley & chimes sit cleanly on top
 *  - Unified FFmpeg EBU R128 mastering (-14 LUFS / <= -1.0 dBTP)
 *
 * Supported filenames in `promo/assets/stems/`:
 *  - Single stem: `<trackId>.{wav,flac,mp3,aiff,m4a,ogg}`
 *  - Split Chaos/Bliss stems: `<trackId>.chaos.*` + `<trackId>.bliss.*`
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SAMPLE_RATE, clamp } from "./dsp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const STEMS_DIR = path.resolve(__dirname, "../../assets/stems");
const SUPPORTED_EXTS = [".wav", ".flac", ".aiff", ".aif", ".mp3", ".m4a", ".ogg"];

function findStemFile(baseName, stemsDir = STEMS_DIR) {
  if (!fs.existsSync(stemsDir)) return null;
  for (const ext of SUPPORTED_EXTS) {
    const candidate = path.join(stemsDir, `${baseName}${ext}`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Decode any FFmpeg-supported audio file to 48 kHz stereo Float32 arrays.
 */
export function decodeAudioToFloat32(filePath, targetSamples) {
  const res = spawnSync(
    "ffmpeg",
    [
      "-v", "error",
      "-i", filePath,
      "-ac", "2",
      "-ar", String(SAMPLE_RATE),
      "-f", "f32le",
      "pipe:1",
    ],
    { maxBuffer: 256 * 1024 * 1024 }
  );

  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`ffmpeg decode failed for ${filePath}: ${res.stderr?.toString("utf8")}`);
  }

  const raw = res.stdout;
  const f32 = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  const decodedFrames = Math.floor(f32.length / 2);
  const outL = new Float32Array(targetSamples);
  const outR = new Float32Array(targetSamples);

  const copyFrames = Math.min(decodedFrames, targetSamples);
  for (let i = 0; i < copyFrames; i++) {
    outL[i] = f32[i * 2];
    outR[i] = f32[i * 2 + 1];
  }

  // Smooth 40ms fade-out at the end to prevent clicks on trimmed stems
  const fadeLen = Math.min(Math.round(0.04 * SAMPLE_RATE), targetSamples);
  for (let i = 0; i < fadeLen; i++) {
    const idx = targetSamples - 1 - i;
    const g = i / fadeLen;
    outL[idx] *= g;
    outR[idx] *= g;
  }

  return { left: outL, right: outR, decodedSec: decodedFrames / SAMPLE_RATE };
}

/**
 * Detect and load optional external stem(s) for a track.
 * Returns null if no external stems are present (fallback to procedural synthesis).
 */
export function loadExternalMusicStem({
  trackId,
  totalSamples,
  silenceWindows = [],
  chaosEndSec = null,
  blissStartSec = null,
  stemsDir = STEMS_DIR,
}) {
  const fullPath = findStemFile(trackId, stemsDir);
  const chaosPath = findStemFile(`${trackId}.chaos`, stemsDir);
  const blissPath = findStemFile(`${trackId}.bliss`, stemsDir);

  if (!fullPath && !chaosPath && !blissPath) {
    return null;
  }

  const musicL = new Float32Array(totalSamples);
  const musicR = new Float32Array(totalSamples);
  const sources = [];

  if (chaosPath && blissPath && chaosEndSec !== null && blissStartSec !== null) {
    const chaosSamples = Math.min(totalSamples, Math.round(chaosEndSec * SAMPLE_RATE));
    const blissStartIdx = Math.min(totalSamples, Math.round(blissStartSec * SAMPLE_RATE));
    const blissSamples = Math.max(0, totalSamples - blissStartIdx);

    const cDec = decodeAudioToFloat32(chaosPath, chaosSamples);
    const bDec = decodeAudioToFloat32(blissPath, blissSamples);

    const microFade = Math.round(0.025 * SAMPLE_RATE);
    for (let i = 0; i < chaosSamples; i++) {
      const fade = i > chaosSamples - microFade ? (chaosSamples - i) / microFade : 1.0;
      musicL[i] = cDec.left[i] * fade;
      musicR[i] = cDec.right[i] * fade;
    }
    const bloomFade = Math.round(0.35 * SAMPLE_RATE);
    for (let i = 0; i < blissSamples; i++) {
      const fade = i < bloomFade ? i / bloomFade : 1.0;
      musicL[blissStartIdx + i] = bDec.left[i] * fade;
      musicR[blissStartIdx + i] = bDec.right[i] * fade;
    }
    sources.push(path.basename(chaosPath), path.basename(blissPath));
  } else if (fullPath) {
    const dec = decodeAudioToFloat32(fullPath, totalSamples);
    musicL.set(dec.left);
    musicR.set(dec.right);
    sources.push(path.basename(fullPath));
  } else {
    return null;
  }

  // Apply crisp section silence/exhale gates (e.g. Chaos->Bliss exhale or pre-drop silence)
  const gateFade = Math.round(0.012 * SAMPLE_RATE);
  for (const [startSec, endSec] of silenceWindows) {
    const sIdx = Math.max(0, Math.round(startSec * SAMPLE_RATE));
    const eIdx = Math.min(totalSamples, Math.round(endSec * SAMPLE_RATE));
    for (let i = Math.max(0, sIdx - gateFade); i < sIdx; i++) {
      const g = (sIdx - i) / gateFade;
      musicL[i] *= g;
      musicR[i] *= g;
    }
    for (let i = sIdx; i < eIdx; i++) {
      musicL[i] = 0;
      musicR[i] = 0;
    }
    for (let i = eIdx; i < Math.min(totalSamples, eIdx + gateFade); i++) {
      const g = (i - eIdx) / gateFade;
      musicL[i] *= g;
      musicR[i] *= g;
    }
  }

  return { left: musicL, right: musicR, sources };
}

/**
 * Mix an external music stem with the frame-accurate SFX bus using smooth
 * envelope-follower ducking so UI clicks, chimes, and sweeps cut through clearly.
 */
export function mixStemWithSfxDucking(
  musicL,
  musicR,
  sfxL,
  sfxR,
  { musicGain = 0.86, sfxGain = 1.0, maxDuckDb = 4.0 } = {}
) {
  const n = musicL.length;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);

  const attack = Math.exp(-1 / (0.008 * SAMPLE_RATE));
  const release = Math.exp(-1 / (0.18 * SAMPLE_RATE));
  const minDuckGain = Math.pow(10, -maxDuckDb / 20);
  let env = 0;

  for (let i = 0; i < n; i++) {
    const sfxMag = Math.max(Math.abs(sfxL[i]), Math.abs(sfxR[i]));
    env = sfxMag > env ? attack * env + (1 - attack) * sfxMag : release * env + (1 - release) * sfxMag;
    const duckAmount = clamp((env - 0.04) * 3.2, 0, 1);
    const duckGain = 1.0 - duckAmount * (1.0 - minDuckGain);

    outL[i] = musicL[i] * musicGain * duckGain + sfxL[i] * sfxGain;
    outR[i] = musicR[i] * musicGain * duckGain + sfxR[i] * sfxGain;
  }

  return { left: outL, right: outR };
}
