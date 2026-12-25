/**
 * Shared Cue-Sheet Loader & Deterministic Beat/Event Manifest Emitter.
 *
 * Reads the T1 single-source-of-truth contract from `promo/src/design/cues.json`
 * and emits `promo/public/audio/cue-sheet.json` containing:
 *  - Exact composition metadata, sections, and frame-synced cues (matching T1 schema)
 *  - Deterministic beat & bar grids synced to frame timestamps
 *  - Rendered SFX event log & stem source mode (`procedural` vs `external-stem`)
 *  - Verified FFmpeg EBU R128 loudness, true peak, and LRA measurements
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CUES_CONTRACT_PATH = path.resolve(__dirname, "../../src/design/cues.json");
export const CUE_SHEET_OUT_PATH = path.resolve(__dirname, "../../public/audio/cue-sheet.json");

export function loadCuesContract() {
  const raw = fs.readFileSync(CUES_CONTRACT_PATH, "utf8");
  return JSON.parse(raw);
}

/**
 * Generate a deterministic beat & bar grid for a segment [startSec, endSec) at given BPM.
 */
export function buildBeatGrid({ startSec, endSec, bpm, fps = 30, phaseName = "main" }) {
  const beatSec = 60 / bpm;
  const beats = [];
  let beatIdx = 0;
  for (let t = startSec; t < endSec - 1e-4; t += beatSec) {
    const roundedSec = Number(t.toFixed(4));
    beats.push({
      beat: beatIdx,
      bar: Math.floor(beatIdx / 4),
      beatInBar: beatIdx % 4,
      isDownbeat: beatIdx % 4 === 0,
      phase: phaseName,
      sec: roundedSec,
      frame: Math.round(roundedSec * fps),
    });
    beatIdx++;
  }
  return beats;
}

/**
 * Merge and write a track's generated beat/cue-sheet entry into `promo/public/audio/cue-sheet.json`.
 */
export function recordTrackCueSheet(trackKey, trackData, contract) {
  let manifest = {
    version: contract.version,
    fps: contract.fps,
    sourceContract: "promo/src/design/cues.json",
    audioSpec: contract.audioSpec,
    tracks: {},
  };

  if (fs.existsSync(CUE_SHEET_OUT_PATH)) {
    try {
      const existing = JSON.parse(fs.readFileSync(CUE_SHEET_OUT_PATH, "utf8"));
      if (existing && typeof existing === "object" && existing.tracks) {
        manifest = {
          ...existing,
          version: contract.version,
          fps: contract.fps,
          audioSpec: contract.audioSpec,
        };
      }
    } catch {
      // Overwrite corrupted file cleanly
    }
  }

  manifest.tracks[trackKey] = trackData;

  // Deterministic key ordering
  const sortedTracks = {};
  for (const k of Object.keys(manifest.tracks).sort()) {
    sortedTracks[k] = manifest.tracks[k];
  }
  manifest.tracks = sortedTracks;

  fs.mkdirSync(path.dirname(CUE_SHEET_OUT_PATH), { recursive: true });
  fs.writeFileSync(CUE_SHEET_OUT_PATH, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return CUE_SHEET_OUT_PATH;
}
