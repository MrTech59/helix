use std::io::Cursor;
use std::sync::Arc;

use async_trait::async_trait;
use ogg::reading::PacketReader;
use rusty_opus::OpusDecoder;
use uuid::Uuid;

use crate::voice::{
    is_voice_transcription_supported, VoiceManager, VOICE_MAX_PCM16_BYTES, VOICE_SAMPLE_RATE_HZ,
};

pub const TARGET_SAMPLE_RATE_HZ: u32 = VOICE_SAMPLE_RATE_HZ;
const OPUS_DECODE_SAMPLE_RATE_HZ: u32 = 48_000;
/// Maximum Opus frame duration is 120 ms = 5,760 samples per channel at 48 kHz.
const MAX_OPUS_FRAME_SAMPLES_PER_CHANNEL: usize = 5_760;

/// Structured error returned by [`VoiceTranscriber::transcribe_pcm16`] so callers can
/// surface friendly, actionable messages (e.g., pointing to Settings -> Voice).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VoiceTranscribeError {
    NotInstalled,
    UnsupportedPlatform(String),
    Failed(String),
}

impl std::fmt::Display for VoiceTranscribeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotInstalled => write!(f, "Local Parakeet voice model is not installed."),
            Self::UnsupportedPlatform(msg) => write!(f, "{}", msg),
            Self::Failed(msg) => write!(f, "{}", msg),
        }
    }
}

/// Pluggable local speech-to-text interface. Production uses [`ParakeetVoiceTranscriber`]
/// backed by [`VoiceManager::transcribe_pcm16`]; tests can inject a deterministic mock.
#[async_trait]
pub trait VoiceTranscriber: Send + Sync {
    async fn transcribe_pcm16(
        &self,
        pcm16_bytes: &[u8],
        sample_rate: u32,
    ) -> Result<String, VoiceTranscribeError>;
}

/// Local Parakeet STT transcriber backed by [`VoiceManager`].
pub struct ParakeetVoiceTranscriber {
    voice_manager: Arc<VoiceManager>,
}

impl ParakeetVoiceTranscriber {
    pub fn new(voice_manager: Arc<VoiceManager>) -> Self {
        Self { voice_manager }
    }
}

#[async_trait]
impl VoiceTranscriber for ParakeetVoiceTranscriber {
    async fn transcribe_pcm16(
        &self,
        pcm16_bytes: &[u8],
        sample_rate: u32,
    ) -> Result<String, VoiceTranscribeError> {
        if !is_voice_transcription_supported() {
            return Err(VoiceTranscribeError::UnsupportedPlatform(
                "Local voice transcription (Parakeet ONNX) is not supported on this platform."
                    .to_string(),
            ));
        }

        let status = self.voice_manager.get_status().await;
        if !status.installed {
            return Err(VoiceTranscribeError::NotInstalled);
        }

        let res = self
            .voice_manager
            .transcribe_pcm16(pcm16_bytes, sample_rate)
            .await
            .map_err(|err| {
                let lower = err.to_ascii_lowercase();
                if lower.contains("not downloaded") || lower.contains("not installed") {
                    VoiceTranscribeError::NotInstalled
                } else if lower.contains("not supported") {
                    VoiceTranscribeError::UnsupportedPlatform(err)
                } else {
                    VoiceTranscribeError::Failed(err)
                }
            })?;

        Ok(res.text)
    }
}

/// Decode an audio payload (typically Telegram `.ogg`/Opus voice note, or `.wav`/other audio)
/// into 16 kHz mono signed 16-bit little-endian PCM bytes (`s16le`) suitable for
/// [`VoiceManager::transcribe_pcm16`].
///
/// Strategy:
/// 1. In-process pure-Rust OGG/Opus decoder + resampler for Ogg/Opus streams.
/// 2. In-process pure-Rust WAV decoder + resampler for RIFF/WAVE streams.
/// 3. Fallback to `ffmpeg` subprocess for any other format or if in-process decoding fails.
pub async fn decode_audio_to_pcm16_16khz(
    bytes: &[u8],
    mime_type: Option<&str>,
    file_name: Option<&str>,
) -> Result<Vec<u8>, String> {
    if bytes.is_empty() {
        return Err("Audio payload is empty".to_string());
    }

    let mut in_process_err: Option<String> = None;

    if looks_like_ogg(bytes, mime_type, file_name) {
        match decode_ogg_opus_to_pcm16_16khz(bytes) {
            Ok(pcm) => return Ok(pcm),
            Err(err) => in_process_err = Some(err),
        }
    } else if looks_like_wav(bytes, mime_type, file_name) {
        match decode_wav_to_pcm16_16khz(bytes) {
            Ok(pcm) => return Ok(pcm),
            Err(err) => in_process_err = Some(err),
        }
    }

    match decode_audio_with_ffmpeg(bytes, file_name).await {
        Ok(pcm) => Ok(pcm),
        Err(ffmpeg_err) => match in_process_err {
            Some(rust_err) => Err(format!(
                "In-process audio decode failed ({}); ffmpeg fallback also failed ({})",
                rust_err, ffmpeg_err
            )),
            None => Err(format!("Audio decode via ffmpeg failed: {}", ffmpeg_err)),
        },
    }
}

/// Pure-Rust OGG/Opus (RFC 7845 + RFC 6716) decoder that outputs 16 kHz mono PCM16 LE bytes.
pub fn decode_ogg_opus_to_pcm16_16khz(ogg_bytes: &[u8]) -> Result<Vec<u8>, String> {
    if ogg_bytes.is_empty() {
        return Err("OGG/Opus payload is empty".to_string());
    }

    let mut reader = PacketReader::new(Cursor::new(ogg_bytes));
    let mut channels: usize = 0;
    let mut pre_skip_remaining: usize = 0;
    let mut output_gain_scale: f32 = 1.0;
    let mut decoder: Option<OpusDecoder> = None;
    let mut saw_opus_tags = false;

    let mut mono_48k: Vec<f32> = Vec::new();
    let mut decode_buf: Vec<f32> = Vec::new();

    // Cap raw 48kHz samples to slightly above the 5-minute 16kHz limit to prevent OOM on malformed inputs.
    let max_48k_samples = (VOICE_MAX_PCM16_BYTES / 2)
        .saturating_mul((OPUS_DECODE_SAMPLE_RATE_HZ / TARGET_SAMPLE_RATE_HZ) as usize)
        .saturating_add(OPUS_DECODE_SAMPLE_RATE_HZ as usize);

    loop {
        let packet = match reader.read_packet() {
            Ok(Some(p)) => p,
            Ok(None) => break,
            Err(err) => {
                return Err(format!("Failed reading OGG packet: {}", err));
            }
        };

        let data = packet.data.as_slice();
        if data.is_empty() {
            continue;
        }

        if decoder.is_none() {
            if data.len() < 19 || !data.starts_with(b"OpusHead") {
                return Err("OGG stream does not begin with a valid OpusHead header".to_string());
            }
            let ch = data[9] as usize;
            if ch != 1 && ch != 2 {
                return Err(format!(
                    "Unsupported Opus channel count {} (expected 1 or 2)",
                    ch
                ));
            }
            let pre_skip = u16::from_le_bytes([data[10], data[11]]) as usize;
            let output_gain_q78 = i16::from_le_bytes([data[16], data[17]]);
            if output_gain_q78 != 0 {
                // RFC 7845 section 5.1: gain in dB = output_gain / 256.0
                output_gain_scale = 10.0f32.powf((output_gain_q78 as f32) / (256.0 * 20.0));
            }
            channels = ch;
            pre_skip_remaining = pre_skip;
            let dec = OpusDecoder::new(OPUS_DECODE_SAMPLE_RATE_HZ as i32, channels)
                .map_err(|e| format!("Failed to initialize Opus decoder: {:?}", e))?;
            decoder = Some(dec);
            decode_buf.resize(MAX_OPUS_FRAME_SAMPLES_PER_CHANNEL * channels, 0.0f32);
            continue;
        }

        if !saw_opus_tags && data.starts_with(b"OpusTags") {
            saw_opus_tags = true;
            continue;
        }
        saw_opus_tags = true;

        let dec = decoder.as_mut().expect("decoder initialized");
        let decoded_per_ch = dec
            .decode(data, MAX_OPUS_FRAME_SAMPLES_PER_CHANNEL, &mut decode_buf)
            .map_err(|e| format!("Opus frame decode error: {:?}", e))?;

        for frame_idx in 0..decoded_per_ch {
            if pre_skip_remaining > 0 {
                pre_skip_remaining -= 1;
                continue;
            }
            let sample = if channels == 1 {
                decode_buf[frame_idx]
            } else {
                let base = frame_idx * channels;
                (decode_buf[base] + decode_buf[base + 1]) * 0.5
            };
            mono_48k.push(sample * output_gain_scale);
        }

        if mono_48k.len() > max_48k_samples {
            return Err("Audio recording exceeds the 5 minute maximum length".to_string());
        }
    }

    if decoder.is_none() {
        return Err("No OpusHead header found in OGG stream".to_string());
    }
    if mono_48k.is_empty() {
        return Err("OGG/Opus stream contained no decodable audio samples".to_string());
    }

    let mono_16k = resample_mono_f32(&mono_48k, OPUS_DECODE_SAMPLE_RATE_HZ, TARGET_SAMPLE_RATE_HZ);
    f32_samples_to_pcm16_le(&mono_16k)
}

/// Pure-Rust RIFF/WAVE decoder (PCM 16-bit LE or IEEE float 32-bit LE) -> 16 kHz mono PCM16 LE.
pub fn decode_wav_to_pcm16_16khz(wav_bytes: &[u8]) -> Result<Vec<u8>, String> {
    if wav_bytes.len() < 44 || &wav_bytes[0..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
        return Err("Not a valid RIFF/WAVE header".to_string());
    }

    let mut pos = 12usize;
    let mut audio_format: u16 = 0;
    let mut channels: u16 = 0;
    let mut sample_rate: u32 = 0;
    let mut bits_per_sample: u16 = 0;
    let mut data_slice: Option<&[u8]> = None;

    while pos + 8 <= wav_bytes.len() {
        let chunk_id = &wav_bytes[pos..pos + 4];
        let chunk_size = u32::from_le_bytes([
            wav_bytes[pos + 4],
            wav_bytes[pos + 5],
            wav_bytes[pos + 6],
            wav_bytes[pos + 7],
        ]) as usize;
        pos += 8;
        let end = pos.saturating_add(chunk_size).min(wav_bytes.len());
        let chunk = &wav_bytes[pos..end];

        if chunk_id == b"fmt " && chunk.len() >= 16 {
            audio_format = u16::from_le_bytes([chunk[0], chunk[1]]);
            channels = u16::from_le_bytes([chunk[2], chunk[3]]);
            sample_rate = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
            bits_per_sample = u16::from_le_bytes([chunk[14], chunk[15]]);
        } else if chunk_id == b"data" {
            data_slice = Some(chunk);
            break;
        }

        // Chunks are word-aligned (padded to even byte boundary).
        pos = end + (chunk_size % 2);
    }

    let data = data_slice.ok_or_else(|| "WAV file missing 'data' chunk".to_string())?;
    if channels == 0 || sample_rate == 0 {
        return Err("WAV file missing valid 'fmt ' chunk".to_string());
    }

    let ch = channels as usize;
    let mut mono: Vec<f32> = Vec::new();
    match (audio_format, bits_per_sample) {
        (1, 16) => {
            let frame_bytes = ch * 2;
            mono.reserve(data.len() / frame_bytes.max(1));
            for frame in data.chunks_exact(frame_bytes) {
                let mut sum = 0.0f32;
                for c in 0..ch {
                    let s = i16::from_le_bytes([frame[c * 2], frame[c * 2 + 1]]);
                    sum += s as f32 / 32768.0;
                }
                mono.push(sum / ch as f32);
            }
        }
        (3, 32) => {
            let frame_bytes = ch * 4;
            mono.reserve(data.len() / frame_bytes.max(1));
            for frame in data.chunks_exact(frame_bytes) {
                let mut sum = 0.0f32;
                for c in 0..ch {
                    let s = f32::from_le_bytes([
                        frame[c * 4],
                        frame[c * 4 + 1],
                        frame[c * 4 + 2],
                        frame[c * 4 + 3],
                    ]);
                    sum += s;
                }
                mono.push(sum / ch as f32);
            }
        }
        _ => {
            return Err(format!(
                "Unsupported WAV format={} bits_per_sample={}",
                audio_format, bits_per_sample
            ));
        }
    }

    if mono.is_empty() {
        return Err("WAV file contained no audio samples".to_string());
    }

    let resampled = resample_mono_f32(&mono, sample_rate, TARGET_SAMPLE_RATE_HZ);
    f32_samples_to_pcm16_le(&resampled)
}

/// Resample mono f32 samples from `src_rate` to `dst_rate`.
/// Uses box-averaging decimation for integer downsampling (e.g. 48 kHz -> 16 kHz = 3:1)
/// to reduce aliasing, and linear interpolation for general ratios.
pub fn resample_mono_f32(samples: &[f32], src_rate: u32, dst_rate: u32) -> Vec<f32> {
    if samples.is_empty() || src_rate == 0 || dst_rate == 0 {
        return Vec::new();
    }
    if src_rate == dst_rate {
        return samples.to_vec();
    }

    if src_rate > dst_rate && src_rate % dst_rate == 0 {
        let factor = (src_rate / dst_rate) as usize;
        let out_len = samples.len() / factor;
        let mut out = Vec::with_capacity(out_len);
        let inv = 1.0f32 / factor as f32;
        for chunk in samples.chunks_exact(factor) {
            let sum: f32 = chunk.iter().copied().sum();
            out.push(sum * inv);
        }
        return out;
    }

    let ratio = src_rate as f64 / dst_rate as f64;
    let out_len = ((samples.len() as f64) / ratio).round().max(1.0) as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let src_pos = i as f64 * ratio;
        let idx0 = (src_pos.floor() as usize).min(samples.len() - 1);
        let idx1 = (idx0 + 1).min(samples.len() - 1);
        let frac = (src_pos - idx0 as f64) as f32;
        out.push(samples[idx0] * (1.0 - frac) + samples[idx1] * frac);
    }
    out
}

/// Convert normalized `f32` mono samples (`[-1.0, 1.0]`) to little-endian signed 16-bit PCM bytes.
pub fn f32_samples_to_pcm16_le(samples: &[f32]) -> Result<Vec<u8>, String> {
    if samples.is_empty() {
        return Err("Decoded audio is empty".to_string());
    }
    let byte_len = samples.len().saturating_mul(2);
    if byte_len > VOICE_MAX_PCM16_BYTES {
        return Err("Audio recording exceeds the 5 minute maximum length".to_string());
    }
    let mut out = Vec::with_capacity(byte_len);
    for &sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let scaled = (clamped * 32767.0).round() as i16;
        out.extend_from_slice(&scaled.to_le_bytes());
    }
    Ok(out)
}

/// Subprocess fallback using `ffmpeg` to decode arbitrary audio containers to 16 kHz mono PCM16 LE.
pub async fn decode_audio_with_ffmpeg(
    bytes: &[u8],
    file_hint: Option<&str>,
) -> Result<Vec<u8>, String> {
    if bytes.is_empty() {
        return Err("Audio payload is empty".to_string());
    }

    let ext = file_hint
        .and_then(|name| std::path::Path::new(name).extension())
        .and_then(|e| e.to_str())
        .map(|s| {
            s.chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(8)
                .collect::<String>()
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "ogg".to_string());

    let tmp_path = std::env::temp_dir().join(format!("helix-tg-audio-{}.{}", Uuid::new_v4(), ext));
    tokio::fs::write(&tmp_path, bytes)
        .await
        .map_err(|e| format!("Failed writing temp audio file: {}", e))?;

    let output = tokio::process::Command::new("ffmpeg")
        .arg("-hide_banner")
        .arg("-loglevel")
        .arg("error")
        .arg("-y")
        .arg("-i")
        .arg(&tmp_path)
        .arg("-ar")
        .arg(TARGET_SAMPLE_RATE_HZ.to_string())
        .arg("-ac")
        .arg("1")
        .arg("-f")
        .arg("s16le")
        .arg("pipe:1")
        .output()
        .await;

    let _ = tokio::fs::remove_file(&tmp_path).await;

    let output = output.map_err(|e| format!("Failed to invoke ffmpeg: {}", e))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("ffmpeg exited with status {}", output.status)
        } else {
            format!("ffmpeg error: {}", stderr)
        });
    }

    if output.stdout.is_empty() {
        return Err("ffmpeg produced empty PCM output".to_string());
    }
    if output.stdout.len() > VOICE_MAX_PCM16_BYTES {
        return Err("Audio recording exceeds the 5 minute maximum length".to_string());
    }
    Ok(output.stdout)
}

fn looks_like_ogg(bytes: &[u8], mime_type: Option<&str>, file_name: Option<&str>) -> bool {
    if bytes.starts_with(b"OggS") {
        return true;
    }
    if let Some(m) = mime_type {
        let low = m.to_ascii_lowercase();
        if low.contains("ogg") || low.contains("opus") {
            return true;
        }
    }
    if let Some(name) = file_name {
        let low = name.to_ascii_lowercase();
        if low.ends_with(".ogg") || low.ends_with(".oga") || low.ends_with(".opus") {
            return true;
        }
    }
    false
}

fn looks_like_wav(bytes: &[u8], mime_type: Option<&str>, file_name: Option<&str>) -> bool {
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        return true;
    }
    if let Some(m) = mime_type {
        let low = m.to_ascii_lowercase();
        if low.contains("wav") {
            return true;
        }
    }
    if let Some(name) = file_name {
        if name.to_ascii_lowercase().ends_with(".wav") {
            return true;
        }
    }
    false
}
