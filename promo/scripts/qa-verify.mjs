#!/usr/bin/env node
/**
 * Automated Social-Media Video & Audio QA Verification CLI.
 *
 * Verifies every targeted MP4 against `promo/src/design/cues.json`, writes a structured
 * JSON report to `out/qa/qa-report.json`, and exits non-zero if any assertion fails.
 *
 * Usage:
 *   node scripts/qa-verify.mjs [--target all|captain-16x9|captain-9x16|simple-vs-advanced|promo-16x9] [--preview] [--out-dir <dir>]
 */

import fs from "node:fs";
import path from "node:path";
import { loadCuesContract } from "./lib/cue-sheet.mjs";
import { getTargets, parseCliArgs } from "./lib/pipeline-config.mjs";
import { runMediaQa } from "./lib/qa-checks.mjs";

export function verifyTargets({ targetKeys, outDir, preview = false, contract = loadCuesContract() }) {
  const registry = getTargets(contract);
  const results = [];
  let allPassed = true;

  for (const key of targetKeys) {
    const target = registry[key];
    const mp4Path = path.join(outDir, target.outputFile);
    const qa = runMediaQa(mp4Path, target, contract, { preview });
    if (!qa.passed) allPassed = false;
    results.push({
      target: key,
      compositionId: target.compositionId,
      outputFile: target.outputFile,
      ...qa,
    });
  }

  const qaDir = path.join(outDir, "qa");
  fs.mkdirSync(qaDir, { recursive: true });
  const reportPath = path.join(qaDir, "qa-report.json");
  const report = {
    generatedAt: new Date().toISOString(),
    contractVersion: contract.version,
    preview,
    allPassed,
    results,
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  return { allPassed, report, reportPath };
}

export function printQaSummary(report, reportPath) {
  console.log("\n======================================================================");
  console.log(`HELIX PROMO QA REPORT (${report.preview ? "PREVIEW MODE" : "SOCIAL DELIVERY"})`);
  console.log("======================================================================");

  for (const r of report.results) {
    const badge = r.passed ? "PASS" : "FAIL";
    const m = r.metrics || {};
    console.log(`\n[${badge}] ${r.target} -> ${r.outputFile} (${r.fileSizeMb ?? 0} MB)`);
    if (m.width) {
      console.log(
        `  Video : ${m.width}x${m.height} @ ${m.fps} fps | ${m.durationSec}s | ${m.videoCodec} (${m.videoProfile}) ${m.pixelFormat} | ${m.colorSpace}/${m.colorPrimaries}/${m.colorTransfer} | faststart=${m.faststart} | ${m.videoBitrateKbps} kbps`
      );
      console.log(
        `  Audio : ${m.audioCodec} ${m.audioSampleRate} Hz ${m.audioChannels}ch ${m.audioBitrateKbps} kbps | I=${m.integratedLufs} LUFS | TP=${m.truePeakDbtp} dBTP | LRA=${m.lraLu} LU`
      );
      console.log(
        `  Frames: blackIntervals=${m.blackIntervals} (max=${m.maxBlackSec}s, total=${m.totalBlackSec}s)`
      );
    }
    for (const w of r.warnings || []) {
      console.log(`  WARN  : ${w}`);
    }
    for (const f of r.failures || []) {
      console.log(`  ERROR : ${f}`);
    }
  }

  console.log(`\nReport written to: ${reportPath}`);
  console.log(`Overall Status   : ${report.allPassed ? "ALL CHECKS PASSED" : "FAILED"}\n`);
}

function isMainModule() {
  return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
}

if (isMainModule()) {
  try {
    const contract = loadCuesContract();
    const registry = getTargets(contract);
    const opts = parseCliArgs(process.argv.slice(2), Object.keys(registry));
    if (opts.help) {
      console.log(
        "Usage: node scripts/qa-verify.mjs [--target all|captain-16x9|captain-9x16|simple-vs-advanced|promo-16x9|promo-9x16] [--preview] [--out-dir <dir>]"
      );
      process.exit(0);
    }
    const { allPassed, report, reportPath } = verifyTargets({
      targetKeys: opts.targets,
      outDir: opts.outDir,
      preview: opts.preview,
      contract,
    });
    printQaSummary(report, reportPath);
    process.exit(allPassed ? 0 : 1);
  } catch (err) {
    console.error(`[qa-verify] Fatal error: ${err.message}`);
    process.exit(1);
  }
}
