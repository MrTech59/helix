/**
 * Broadcast & Social-Media FFmpeg EBU R128 Mastering & Verification Engine.
 *
 * Two-pass EBU R128 loudness normalization:
 *  - High-pass DC/subsonic filter at 28 Hz
 *  - Integrated Loudness target: -14.0 LUFS (+/- 1.0 LU)
 *  - True Peak ceiling: <= -1.0 dBTP (zero clipping)
 *  - Loudness Range (LRA): preserves natural dynamic contrast
 *  - 48,000 Hz, 16-bit signed PCM stereo with TPDF triangular dither
 *
 * Automatically verifies the mastered output with `ffprobe` + `ffmpeg ebur128` + `astats`.
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { SAMPLE_RATE, writeWavFloat32 } from "./dsp.mjs";

function runFfmpeg(args) {
  const res = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed (exit ${res.status}):\n${res.stderr}`);
  }
  return res.stderr || "";
}

function parseLoudnormJson(stderr) {
  const start = stderr.lastIndexOf("{");
  const end = stderr.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`Could not parse loudnorm JSON from ffmpeg output:\n${stderr.slice(-1200)}`);
  }
  return JSON.parse(stderr.slice(start, end + 1));
}

/**
 * Measure final WAV with `ffprobe` + `ffmpeg ebur128=peak=true,astats`.
 */
export function verifyMasteredAudio(filePath, expectedDurationSec, audioSpec = {}) {
  const targetLufs = audioSpec.targetLufs ?? -14.0;
  const lufsTolerance = audioSpec.lufsTolerance ?? 1.0;
  const maxTruePeakDbtp = audioSpec.maxTruePeakDbtp ?? -1.0;
  const expectedSr = audioSpec.sampleRate ?? SAMPLE_RATE;

  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", filePath],
    { encoding: "utf8" }
  );
  if (probe.error) throw probe.error;
  if (probe.status !== 0) {
    throw new Error(`ffprobe failed on ${filePath}: ${probe.stderr}`);
  }
  const meta = JSON.parse(probe.stdout);
  const stream = meta.streams?.find((s) => s.codec_type === "audio");
  if (!stream) throw new Error(`No audio stream found in ${filePath}`);

  const stderr = runFfmpeg([
    "-hide_banner",
    "-i", filePath,
    "-af", "ebur128=peak=true,astats=metadata=1:reset=0",
    "-f", "null",
    "-",
  ]);

  // Parse Summary block from ebur128
  const summaryIdx = stderr.lastIndexOf("Summary:");
  const summary = summaryIdx >= 0 ? stderr.slice(summaryIdx) : stderr;

  const integratedMatch = summary.match(/Integrated loudness:[\s\S]*?I:\s*([-\d.]+)\s*LUFS/);
  const lraMatch = summary.match(/Loudness range:[\s\S]*?LRA:\s*([-\d.]+)\s*LU/);
  const truePeakMatch = summary.match(/True peak:[\s\S]*?Peak:\s*([-\d.]+)\s*dBFS/);
  const peakLevelMatches = [...stderr.matchAll(/Peak level dB:\s*([-\d.]+)/g)];
  const rmsLevelMatches = [...stderr.matchAll(/RMS level dB:\s*([-\d.]+)/g)];
  const flatFactorMatches = [...stderr.matchAll(/Flat factor:\s*([-\d.]+)/g)];

  const integratedLufs = integratedMatch ? parseFloat(integratedMatch[1]) : NaN;
  const lraLu = lraMatch ? parseFloat(lraMatch[1]) : NaN;
  const truePeakDbtp = truePeakMatch ? parseFloat(truePeakMatch[1]) : NaN;
  const samplePeakDbfs = peakLevelMatches.length
    ? parseFloat(peakLevelMatches[peakLevelMatches.length - 1][1])
    : NaN;
  const rmsDbfs = rmsLevelMatches.length
    ? parseFloat(rmsLevelMatches[rmsLevelMatches.length - 1][1])
    : NaN;
  const flatFactor = flatFactorMatches.length
    ? parseFloat(flatFactorMatches[flatFactorMatches.length - 1][1])
    : 0;

  const sampleRate = parseInt(stream.sample_rate, 10);
  const channels = parseInt(stream.channels, 10);
  const bitDepth = parseInt(stream.bits_per_sample, 10);
  const durationSec = parseFloat(meta.format?.duration ?? stream.duration ?? "0");
  const fileSizeBytes = fs.statSync(filePath).size;

  const failures = [];
  if (sampleRate !== expectedSr) {
    failures.push(`sampleRate ${sampleRate} !== ${expectedSr}`);
  }
  if (channels !== 2) {
    failures.push(`channels ${channels} !== 2`);
  }
  if (bitDepth !== 16) {
    failures.push(`bitDepth ${bitDepth} !== 16`);
  }
  if (expectedDurationSec && Math.abs(durationSec - expectedDurationSec) > 0.02) {
    failures.push(`duration ${durationSec.toFixed(3)}s vs expected ${expectedDurationSec.toFixed(3)}s`);
  }
  if (!Number.isFinite(integratedLufs) || Math.abs(integratedLufs - targetLufs) > lufsTolerance) {
    failures.push(`integrated loudness ${integratedLufs} LUFS outside ${targetLufs} +/- ${lufsTolerance}`);
  }
  if (!Number.isFinite(truePeakDbtp) || truePeakDbtp > maxTruePeakDbtp) {
    failures.push(`true peak ${truePeakDbtp} dBTP exceeds ceiling ${maxTruePeakDbtp} dBTP`);
  }

  return {
    passed: failures.length === 0,
    failures,
    sampleRate,
    channels,
    bitDepth,
    durationSec: Number(durationSec.toFixed(3)),
    fileSizeBytes,
    integratedLufs,
    lraLu,
    truePeakDbtp,
    samplePeakDbfs,
    rmsDbfs,
    flatFactor,
  };
}

/**
 * Master a 48 kHz Float32 stereo mix to a broadcast-ready 16-bit 48 kHz WAV
 * using two-pass FFmpeg EBU R128 loudness normalization + safety true-peak limiter.
 */
export function masterWithFfmpegEbuR128({
  left,
  right,
  outPath,
  durationSeconds,
  audioSpec = {},
}) {
  const targetLufs = audioSpec.targetLufs ?? -14.0;
  // Aim 0.6 dB below ceiling + 4x oversampled true-peak limiter so downsampling Gibbs ringing stays <= -1.0 dBTP
  const targetTp = Math.min((audioSpec.maxTruePeakDbtp ?? -1.0) - 0.6, -1.6);
  const targetLra = 8.0;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.premaster.tmp.wav`;

  try {
    writeWavFloat32(tmpPath, left, right, SAMPLE_RATE);

    // Pass 1: Measure EBU R128 statistics
    const pass1Stderr = runFfmpeg([
      "-hide_banner",
      "-y",
      "-i", tmpPath,
      "-af", `highpass=f=28,loudnorm=I=${targetLufs}:TP=${targetTp}:LRA=${targetLra}:print_format=json`,
      "-f", "null",
      "-",
    ]);
    const measured = parseLoudnormJson(pass1Stderr);

    // Pass 2: Linear loudness normalization + 4x oversampled true-peak limiter + TPDF dither
    const filterChain = [
      "highpass=f=28",
      `loudnorm=I=${targetLufs}:TP=${targetTp}:LRA=${targetLra}` +
        `:measured_I=${measured.input_i}` +
        `:measured_LRA=${measured.input_lra}` +
        `:measured_TP=${measured.input_tp}` +
        `:measured_thresh=${measured.input_thresh}` +
        `:offset=${measured.target_offset}` +
        `:linear=true`,
      `aresample=${SAMPLE_RATE * 4}`,
      "alimiter=limit=-1.6dB:level=false:attack=1.5:release=40",
      `aresample=${SAMPLE_RATE}:dither_method=triangular`,
    ].join(",");

    runFfmpeg([
      "-hide_banner",
      "-y",
      "-i", tmpPath,
      "-af", filterChain,
      "-t", durationSeconds.toFixed(6),
      "-c:a", "pcm_s16le",
      "-ar", String(SAMPLE_RATE),
      "-ac", "2",
      outPath,
    ]);

    const metrics = verifyMasteredAudio(outPath, durationSeconds, audioSpec);
    if (!metrics.passed) {
      throw new Error(
        `Mastering QA verification failed for ${path.basename(outPath)}: ${metrics.failures.join("; ")}`
      );
    }
    return metrics;
  } finally {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
  }
}
