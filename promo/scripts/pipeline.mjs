#!/usr/bin/env node
/**
 * Unified Single-Command Social-Media Production & QA Pipeline for Helix Promo Videos.
 *
 * Orchestrates:
 *   1. Audio generation / external stem-mix + two-pass FFmpeg EBU R128 mastering
 *   2. Remotion composition rendering (high-quality intermediate or fast --preview)
 *   3. FFmpeg social-media delivery encode (H.264 High Profile, yuv420p, BT.709 color tags,
 *      -movflags +faststart, single-generation 320 kbps AAC 48 kHz stereo from mastered WAV)
 *   4. Cover thumbnail PNG extraction (`out/thumbnails/<slug>-thumb.png`)
 *   5. Storyboard contact-sheet PNG generation (`out/qa/<slug>-contact-sheet.png`)
 *      + 9:16 vertical safe-zone proof overlay (`out/qa/<slug>-safe-zones.png`)
 *   6. Automated QA verification (`out/qa/qa-report.json`), exiting non-zero on failure
 *
 * Usage:
 *   node scripts/pipeline.mjs --target all
 *   node scripts/pipeline.mjs --target captain-16x9 --preview
 *   node scripts/pipeline.mjs --target captain-16x9,simple-vs-advanced --skip-audio
 *   node scripts/pipeline.mjs --qa-only
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadCuesContract } from "./lib/cue-sheet.mjs";
import {
  PROMO_ROOT,
  PUBLIC_DIR,
  getTargets,
  parseCliArgs,
  buildSocialEncodeArgs,
  buildContactSheetFilter,
  buildSafeZoneOverlayFilter,
} from "./lib/pipeline-config.mjs";
import { verifyTargets, printQaSummary } from "./qa-verify.mjs";

const REMOTION_CLI = path.join(PROMO_ROOT, "node_modules", "@remotion", "cli", "remotion-cli.js");

function printHelp() {
  console.log(`
Helix Social-Media Video Production & QA Pipeline

Usage:
  node scripts/pipeline.mjs [options]

Options:
  --target, -t <list>   Target cut(s): captain-16x9, captain-9x16, simple-vs-advanced,
                        promo-16x9, promo-9x16, or all (comma-separated supported).
                        Default: all (primary 4 cuts)
  --preview             Fast iteration mode (50% scale, CRF 22, veryfast preset)
  --skip-audio          Reuse existing mastered WAVs in public/audio/
  --skip-render         Skip Remotion render; regenerate thumbnails/QA on existing MP4s
  --qa-only             Run automated QA verification only
  --out-dir <path>      Output directory (default: promo/out)
  --help, -h            Show this help message
`);
}

function runChecked(cmd, args, { cwd = PROMO_ROOT, label = cmd, stdio = "inherit" } = {}) {
  const start = Date.now();
  const res = spawnSync(cmd, args, {
    cwd,
    stdio,
    encoding: stdio === "pipe" ? "utf8" : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const detail = stdio === "pipe" && res.stderr ? `\n${res.stderr.slice(-2000)}` : "";
    throw new Error(`${label} failed with exit code ${res.status}${detail}`);
  }
  return ((Date.now() - start) / 1000).toFixed(1);
}

function generateAudioForTargets(targetObjects) {
  const scriptsNeeded = [...new Set(targetObjects.map((t) => t.audioScript))];
  console.log(`\n[1/5] Generating & mastering audio (${scriptsNeeded.length} script(s))...`);
  for (const relScript of scriptsNeeded) {
    const scriptPath = path.join(PROMO_ROOT, relScript);
    console.log(`  -> node ${relScript}`);
    const secs = runChecked(process.execPath, [scriptPath], { label: relScript });
    console.log(`  ✓ ${relScript} completed in ${secs}s`);
  }
}

function renderRemotionIntermediate(target, intermediatePath, { preview }) {
  fs.mkdirSync(path.dirname(intermediatePath), { recursive: true });
  const args = [
    REMOTION_CLI,
    "render",
    "src/index.ts",
    target.compositionId,
    intermediatePath,
    "--codec=h264",
    "--pixel-format=yuv420p",
    `--crf=${preview ? 22 : 12}`,
    "--overwrite",
  ];
  if (preview) {
    args.push("--scale=0.5");
  }
  console.log(
    `  -> Remotion render ${target.compositionId} (${preview ? "preview 50%" : "master CRF 12"})`
  );
  const secs = runChecked(process.execPath, args, { label: `remotion render ${target.compositionId}` });
  console.log(`  ✓ Rendered intermediate in ${secs}s`);
}

function encodeSocialDelivery(target, intermediatePath, finalMp4Path, contract, { preview }) {
  const masteredWavPath = path.join(PUBLIC_DIR, target.audioRelPath);
  if (!fs.existsSync(masteredWavPath)) {
    throw new Error(
      `Mastered audio WAV missing: ${masteredWavPath}. Run without --skip-audio to generate it.`
    );
  }
  fs.mkdirSync(path.dirname(finalMp4Path), { recursive: true });

  const ffmpegArgs = buildSocialEncodeArgs({
    inputVideoPath: intermediatePath,
    inputAudioPath: masteredWavPath,
    outputPath: finalMp4Path,
    durationSeconds: target.durationSeconds,
    preview,
    videoSpec: contract.videoSpec,
    audioBitrateKbps: 320,
  });

  console.log(
    `  -> FFmpeg social delivery encode (H.264 High, BT.709, faststart, 320k AAC from WAV)`
  );
  const secs = runChecked("ffmpeg", ffmpegArgs, {
    label: `ffmpeg social encode ${target.slug}`,
    stdio: "pipe",
  });
  console.log(`  ✓ Encoded ${path.basename(finalMp4Path)} in ${secs}s`);
}

function extractThumbnail(target, mp4Path, thumbDir) {
  fs.mkdirSync(thumbDir, { recursive: true });
  const thumbPath = path.join(thumbDir, `${target.slug}-thumb.png`);
  const seekSec = Math.min(target.heroThumbSec, Math.max(0, target.durationSeconds - 0.5));
  runChecked(
    "ffmpeg",
    [
      "-hide_banner",
      "-y",
      "-ss", seekSec.toFixed(2),
      "-i", mp4Path,
      "-frames:v", "1",
      "-update", "1",
      thumbPath,
    ],
    { label: `thumbnail ${target.slug}`, stdio: "pipe" }
  );
  console.log(`  ✓ Thumbnail saved: ${path.relative(PROMO_ROOT, thumbPath)} (@ ${seekSec.toFixed(1)}s)`);
  return thumbPath;
}

function generateQaVisuals(target, mp4Path, qaDir, contract, { preview }) {
  fs.mkdirSync(qaDir, { recursive: true });
  const sheetPath = path.join(qaDir, `${target.slug}-contact-sheet.png`);
  const tileWidth = target.isVertical ? 270 : 480;
  const filter = buildContactSheetFilter({
    durationSeconds: target.durationSeconds,
    cols: 4,
    rows: 3,
    tileWidth,
  });

  runChecked(
    "ffmpeg",
    [
      "-hide_banner",
      "-y",
      "-i", mp4Path,
      "-vf", filter,
      "-frames:v", "1",
      "-update", "1",
      sheetPath,
    ],
    { label: `contact-sheet ${target.slug}`, stdio: "pipe" }
  );
  console.log(`  ✓ Contact sheet : ${path.relative(PROMO_ROOT, sheetPath)}`);

  let safeZonePath = null;
  if (target.isVertical) {
    safeZonePath = path.join(qaDir, `${target.slug}-safe-zones.png`);
    const scaleFactor = preview ? 0.5 : 1;
    const rawSafe = contract.safeZones.vertical;
    const scaledSafe = {
      width: Math.round(rawSafe.width * scaleFactor),
      height: Math.round(rawSafe.height * scaleFactor),
      top: Math.round(rawSafe.top * scaleFactor),
      bottom: Math.round(rawSafe.bottom * scaleFactor),
      left: Math.round(rawSafe.left * scaleFactor),
      right: Math.round(rawSafe.right * scaleFactor),
    };
    const safeFilter = buildSafeZoneOverlayFilter(scaledSafe);
    const seekSec = Math.min(target.heroThumbSec, Math.max(0, target.durationSeconds - 0.5));
    runChecked(
      "ffmpeg",
      [
        "-hide_banner",
        "-y",
        "-ss", seekSec.toFixed(2),
        "-i", mp4Path,
        "-vf", safeFilter,
        "-frames:v", "1",
        "-update", "1",
        safeZonePath,
      ],
      { label: `safe-zone-proof ${target.slug}`, stdio: "pipe" }
    );
    console.log(`  ✓ Safe-zone proof: ${path.relative(PROMO_ROOT, safeZonePath)}`);
  }

  return { sheetPath, safeZonePath };
}

function main() {
  const totalStart = Date.now();
  const contract = loadCuesContract();
  const registry = getTargets(contract);
  const opts = parseCliArgs(process.argv.slice(2), Object.keys(registry));

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const targetObjects = opts.targets.map((k) => registry[k]);
  const thumbDir = path.join(opts.outDir, "thumbnails");
  const qaDir = path.join(opts.outDir, "qa");
  const intermediateDir = path.join(opts.outDir, ".intermediates");

  console.log("======================================================================");
  console.log("HELIX SOCIAL-MEDIA PRODUCTION PIPELINE");
  console.log("======================================================================");
  console.log(`Targets : ${opts.targets.join(", ")}`);
  console.log(`Mode    : ${opts.qaOnly ? "QA ONLY" : opts.preview ? "FAST PREVIEW (50%)" : "WORLD-CLASS SOCIAL DELIVERY"}`);
  console.log(`Out Dir : ${opts.outDir}`);

  if (!opts.qaOnly && !opts.skipRender) {
    const manifestPath = path.join(PUBLIC_DIR, "media", "real-ui", "manifest.json");
    const forceRefreshUi = process.argv.includes("--refresh-ui");
    if (forceRefreshUi || !fs.existsSync(manifestPath)) {
      console.log("\n[0/5] Capturing real Helix UI screenshots (2x Retina via Chrome CDP)...");
      const secs = runChecked(process.execPath, [path.join(PROMO_ROOT, "scripts", "capture-real-ui.mjs")], {
        label: "capture-real-ui",
      });
      console.log(`  ✓ Real Helix UI captured in ${secs}s`);
    }
  }

  if (!opts.qaOnly && !opts.skipAudio) {
    generateAudioForTargets(targetObjects);
  } else if (!opts.qaOnly) {
    console.log("\n[1/5] Skipping audio generation (--skip-audio).");
  }

  if (!opts.qaOnly) {
    for (let i = 0; i < targetObjects.length; i++) {
      const target = targetObjects[i];
      const finalMp4Path = path.join(opts.outDir, target.outputFile);
      const intermediatePath = path.join(intermediateDir, `${target.slug}.raw.mp4`);

      console.log(`\n[2-4/5] Producing cut ${i + 1}/${targetObjects.length}: ${target.key} (${target.compositionId})`);

      if (!opts.skipRender) {
        try {
          renderRemotionIntermediate(target, intermediatePath, { preview: opts.preview });
          encodeSocialDelivery(target, intermediatePath, finalMp4Path, contract, {
            preview: opts.preview,
          });
        } finally {
          if (fs.existsSync(intermediatePath)) {
            fs.unlinkSync(intermediatePath);
          }
        }
      } else {
        console.log(`  -> Skipping render/encode (--skip-render), using existing ${target.outputFile}`);
      }

      extractThumbnail(target, finalMp4Path, thumbDir);
      generateQaVisuals(target, finalMp4Path, qaDir, contract, { preview: opts.preview });
    }

    if (fs.existsSync(intermediateDir) && fs.readdirSync(intermediateDir).length === 0) {
      fs.rmdirSync(intermediateDir);
    }
  }

  console.log("\n[5/5] Running automated audio/video QA verification...");
  const { allPassed, report, reportPath } = verifyTargets({
    targetKeys: opts.targets,
    outDir: opts.outDir,
    preview: opts.preview,
    contract,
  });
  printQaSummary(report, reportPath);

  const elapsed = ((Date.now() - totalStart) / 1000).toFixed(1);
  console.log(`Pipeline finished in ${elapsed}s.`);
  process.exit(allPassed ? 0 : 1);
}

try {
  main();
} catch (err) {
  console.error(`\n[pipeline] Fatal error: ${err.message}`);
  process.exit(1);
}
