/**
 * Automated Audio/Video QA Verification Library for Helix Social Delivery MP4s.
 *
 * Validates every delivered MP4 against `promo/src/design/cues.json`:
 *  - Duration (within +/-0.15s) & FPS (exact 30 fps)
 *  - Resolution (1920x1080 or 1080x1920; or 50% scaled in --preview mode)
 *  - Video codec (h264), High Profile, yuv420p, BT.709 color metadata
 *  - Web faststart (`moov` atom before `mdat` atom)
 *  - Audio codec (aac), 48 kHz stereo, >= 256 kbps
 *  - Audio loudness (-14.0 +/- 1.0 LUFS, true peak <= -1.0 dBTP)
 *  - Non-black frame verification (`blackdetect` continuous & cumulative guards)
 */

import fs from "node:fs";
import { spawnSync } from "node:child_process";

/**
 * Parse MP4 top-level ISO BMFF box headers to check whether `moov` precedes `mdat`
 * (proving `-movflags +faststart` was applied).
 */
export function checkMp4Faststart(filePathOrBuffer) {
  const buf = Buffer.isBuffer(filePathOrBuffer)
    ? filePathOrBuffer
    : fs.readFileSync(filePathOrBuffer);

  let offset = 0;
  let moovOffset = -1;
  let mdatOffset = -1;
  const boxes = [];

  while (offset + 8 <= buf.length) {
    let size = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > buf.length) break;
      size = Number(buf.readBigUInt64BE(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = buf.length - offset;
    }

    if (size < headerSize) break;
    boxes.push({ type, offset, size });
    if (type === "moov" && moovOffset === -1) moovOffset = offset;
    if (type === "mdat" && mdatOffset === -1) mdatOffset = offset;

    offset += size;
  }

  return {
    faststart: moovOffset !== -1 && mdatOffset !== -1 && moovOffset < mdatOffset,
    moovOffset,
    mdatOffset,
    boxes: boxes.map((b) => b.type),
  };
}

/**
 * Parse an ffprobe frame-rate string such as "30/1" or "30000/1000".
 */
export function parseFractionFps(rateStr) {
  if (!rateStr || typeof rateStr !== "string") return NaN;
  const parts = rateStr.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    return den > 0 ? num / den : NaN;
  }
  return Number(rateStr);
}

/**
 * Parse EBU R128 integrated loudness, LRA, and true peak from `ffmpeg -af ebur128=peak=true`.
 */
export function parseEbur128Summary(stderr) {
  const summaryIdx = stderr.lastIndexOf("Summary:");
  const summary = summaryIdx >= 0 ? stderr.slice(summaryIdx) : stderr;

  const integratedMatch = summary.match(/Integrated loudness:[\s\S]*?I:\s*([-\d.]+)\s*LUFS/);
  const lraMatch = summary.match(/Loudness range:[\s\S]*?LRA:\s*([-\d.]+)\s*LU/);
  const truePeakMatch = summary.match(/True peak:[\s\S]*?Peak:\s*([-\d.]+)\s*dBFS/);

  return {
    integratedLufs: integratedMatch ? parseFloat(integratedMatch[1]) : NaN,
    lraLu: lraMatch ? parseFloat(lraMatch[1]) : NaN,
    truePeakDbtp: truePeakMatch ? parseFloat(truePeakMatch[1]) : NaN,
  };
}

/**
 * Parse `blackdetect` intervals from FFmpeg stderr.
 */
export function parseBlackDetectOutput(stderr) {
  const intervals = [];
  const regex = /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g;
  let match;
  while ((match = regex.exec(stderr)) !== null) {
    intervals.push({
      startSec: parseFloat(match[1]),
      endSec: parseFloat(match[2]),
      durationSec: parseFloat(match[3]),
    });
  }
  const totalBlackSec = intervals.reduce((acc, item) => acc + item.durationSec, 0);
  const maxBlackSec = intervals.reduce((acc, item) => Math.max(acc, item.durationSec), 0);
  return {
    intervals,
    totalBlackSec: Number(totalBlackSec.toFixed(3)),
    maxBlackSec: Number(maxBlackSec.toFixed(3)),
  };
}

/**
 * Pure validation function comparing probed media specs, loudness, faststart, and
 * non-black frame measurements against `cues.json`.
 */
export function validateMediaSpecs({
  probeData,
  faststartInfo,
  loudness,
  blackInfo,
  target,
  contract,
  preview = false,
}) {
  const failures = [];
  const warnings = [];
  const videoStream = probeData?.streams?.find((s) => s.codec_type === "video");
  const audioStream = probeData?.streams?.find((s) => s.codec_type === "audio");
  const format = probeData?.format ?? {};

  if (!videoStream) {
    failures.push("Missing video stream");
  }
  if (!audioStream) {
    failures.push("Missing audio stream");
  }

  const expectedScale = preview ? 0.5 : 1;
  const expectedWidth = Math.round(target.width * expectedScale);
  const expectedHeight = Math.round(target.height * expectedScale);
  const expectedFps = contract.fps ?? 30;
  const durationSec = parseFloat(format.duration ?? videoStream?.duration ?? "0");
  const fps = parseFractionFps(videoStream?.avg_frame_rate || videoStream?.r_frame_rate);
  const videoBitrateKbps = Math.round((parseInt(videoStream?.bit_rate ?? "0", 10) || 0) / 1000);
  const audioBitrateKbps = Math.round((parseInt(audioStream?.bit_rate ?? "0", 10) || 0) / 1000);
  const audioSampleRate = parseInt(audioStream?.sample_rate ?? "0", 10);
  const audioChannels = parseInt(audioStream?.channels ?? "0", 10);

  if (videoStream) {
    if (videoStream.codec_name !== (contract.videoSpec?.codec ?? "h264")) {
      failures.push(`video codec ${videoStream.codec_name} !== h264`);
    }
    const profile = String(videoStream.profile ?? "").toLowerCase();
    if (!profile.includes("high")) {
      failures.push(`video profile "${videoStream.profile}" is not High`);
    }
    if (videoStream.pix_fmt !== (contract.videoSpec?.pixelFormat ?? "yuv420p")) {
      failures.push(`pixel format ${videoStream.pix_fmt} !== yuv420p`);
    }
    if (videoStream.width !== expectedWidth || videoStream.height !== expectedHeight) {
      failures.push(
        `resolution ${videoStream.width}x${videoStream.height} !== ${expectedWidth}x${expectedHeight}`
      );
    }
    if (!Number.isFinite(fps) || Math.abs(fps - expectedFps) > 0.05) {
      failures.push(`fps ${Number.isFinite(fps) ? fps.toFixed(2) : "NaN"} !== ${expectedFps}`);
    }
    if (Math.abs(durationSec - target.durationSeconds) > 0.15) {
      failures.push(
        `duration ${durationSec.toFixed(3)}s outside ${target.durationSeconds.toFixed(3)}s +/- 0.15s`
      );
    }
    if (videoStream.color_space !== "bt709") {
      failures.push(`color_space "${videoStream.color_space ?? "unset"}" !== bt709`);
    }
    if (videoStream.color_primaries !== "bt709") {
      failures.push(`color_primaries "${videoStream.color_primaries ?? "unset"}" !== bt709`);
    }
    if (videoStream.color_transfer !== "bt709") {
      failures.push(`color_transfer "${videoStream.color_transfer ?? "unset"}" !== bt709`);
    }
  }

  if (!faststartInfo?.faststart) {
    failures.push("MP4 missing faststart (moov atom must precede mdat atom)");
  }

  if (audioStream) {
    if (audioStream.codec_name !== (contract.videoSpec?.audioCodec ?? "aac")) {
      failures.push(`audio codec ${audioStream.codec_name} !== aac`);
    }
    const expectedSr = contract.videoSpec?.audioSampleRate ?? 48000;
    if (audioSampleRate !== expectedSr) {
      failures.push(`audio sample rate ${audioSampleRate} !== ${expectedSr}`);
    }
    if (audioChannels !== 2) {
      failures.push(`audio channels ${audioChannels} !== 2`);
    }
    const minBitrate = contract.videoSpec?.audioBitrateKbps ?? 256;
    if (audioBitrateKbps > 0 && audioBitrateKbps < minBitrate - 10) {
      failures.push(`audio bitrate ${audioBitrateKbps} kbps < ${minBitrate} kbps minimum`);
    }
  }

  const targetLufs = contract.audioSpec?.targetLufs ?? -14.0;
  const lufsTol = contract.audioSpec?.lufsTolerance ?? 1.0;
  const maxTp = contract.audioSpec?.maxTruePeakDbtp ?? -1.0;

  if (!Number.isFinite(loudness?.integratedLufs)) {
    failures.push("Unable to measure integrated LUFS");
  } else if (Math.abs(loudness.integratedLufs - targetLufs) > lufsTol) {
    failures.push(
      `integrated loudness ${loudness.integratedLufs} LUFS outside ${targetLufs} +/- ${lufsTol} LUFS`
    );
  }

  if (!Number.isFinite(loudness?.truePeakDbtp)) {
    failures.push("Unable to measure audio true peak (dBTP)");
  } else if (loudness.truePeakDbtp > maxTp) {
    failures.push(`audio true peak ${loudness.truePeakDbtp} dBTP exceeds ceiling ${maxTp} dBTP`);
  }

  const maxAllowedBlackSec = 1.5;
  const maxAllowedBlackRatio = 0.15;
  if (blackInfo) {
    if (blackInfo.maxBlackSec >= maxAllowedBlackSec) {
      failures.push(
        `detected continuous black screen of ${blackInfo.maxBlackSec}s (>= ${maxAllowedBlackSec}s limit)`
      );
    }
    const ratio = target.durationSeconds > 0 ? blackInfo.totalBlackSec / target.durationSeconds : 0;
    if (ratio >= maxAllowedBlackRatio) {
      failures.push(
        `total black frames ${blackInfo.totalBlackSec}s (${(ratio * 100).toFixed(1)}%) exceeds 15% limit`
      );
    }
  }

  if (!preview && videoBitrateKbps > 0 && videoBitrateKbps < 1200) {
    warnings.push(`video bitrate is relatively low (${videoBitrateKbps} kbps)`);
  }

  return {
    passed: failures.length === 0,
    failures,
    warnings,
    metrics: {
      durationSec: Number(durationSec.toFixed(3)),
      fps: Number.isFinite(fps) ? Number(fps.toFixed(2)) : null,
      width: videoStream?.width ?? null,
      height: videoStream?.height ?? null,
      videoCodec: videoStream?.codec_name ?? null,
      videoProfile: videoStream?.profile ?? null,
      pixelFormat: videoStream?.pix_fmt ?? null,
      colorSpace: videoStream?.color_space ?? null,
      colorPrimaries: videoStream?.color_primaries ?? null,
      colorTransfer: videoStream?.color_transfer ?? null,
      faststart: Boolean(faststartInfo?.faststart),
      videoBitrateKbps,
      audioCodec: audioStream?.codec_name ?? null,
      audioSampleRate,
      audioChannels,
      audioBitrateKbps,
      integratedLufs: loudness?.integratedLufs ?? null,
      lraLu: loudness?.lraLu ?? null,
      truePeakDbtp: loudness?.truePeakDbtp ?? null,
      blackIntervals: blackInfo?.intervals?.length ?? 0,
      maxBlackSec: blackInfo?.maxBlackSec ?? 0,
      totalBlackSec: blackInfo?.totalBlackSec ?? 0,
    },
  };
}

/**
 * Execute full automated QA inspection on an MP4 file on disk.
 */
export function runMediaQa(filePath, target, contract, { preview = false } = {}) {
  if (!fs.existsSync(filePath)) {
    return {
      passed: false,
      filePath,
      failures: [`File does not exist: ${filePath}`],
      warnings: [],
      metrics: {},
    };
  }

  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", filePath],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }
  );
  if (probe.error) throw probe.error;
  if (probe.status !== 0) {
    throw new Error(`ffprobe failed for ${filePath}: ${probe.stderr}`);
  }
  const probeData = JSON.parse(probe.stdout);

  const faststartInfo = checkMp4Faststart(filePath);

  const ebur = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", filePath, "-af", "ebur128=peak=true", "-f", "null", "-"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  if (ebur.error) throw ebur.error;
  if (ebur.status !== 0) {
    throw new Error(`ffmpeg ebur128 failed for ${filePath}: ${ebur.stderr}`);
  }
  const loudness = parseEbur128Summary(ebur.stderr || "");

  const black = spawnSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-i", filePath,
      "-vf", "blackdetect=d=0.4:pix_th=0.05",
      "-an",
      "-f", "null",
      "-",
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  if (black.error) throw black.error;
  if (black.status !== 0) {
    throw new Error(`ffmpeg blackdetect failed for ${filePath}: ${black.stderr}`);
  }
  const blackInfo = parseBlackDetectOutput(black.stderr || "");

  const fileSizeBytes = fs.statSync(filePath).size;
  const result = validateMediaSpecs({
    probeData,
    faststartInfo,
    loudness,
    blackInfo,
    target,
    contract,
    preview,
  });

  return {
    ...result,
    filePath,
    fileSizeBytes,
    fileSizeMb: Number((fileSizeBytes / (1024 * 1024)).toFixed(2)),
  };
}
