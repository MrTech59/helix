use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine as _;
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::io::AsyncWriteExt;
use tokio::sync::{watch, Mutex as TokioMutex};
#[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
use transcribe_rs::onnx::parakeet::{ParakeetModel, ParakeetParams};
#[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
use transcribe_rs::onnx::Quantization;

use crate::events::EventSink;

pub const VOICE_MODEL_ID: &str = "parakeet-tdt-0.6b-v3-int8";
pub const VOICE_MODEL_NAME: &str = "NVIDIA Parakeet TDT 0.6B v3 (INT8)";
pub const VOICE_MODEL_DEFAULT_BASE_URL: &str =
    "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main";

pub const VOICE_SAMPLE_RATE_HZ: u32 = 16_000;
/// 5 minutes of 16 kHz mono 16-bit PCM = 16,000 * 2 * 300 = 9,600,000 bytes.
pub const VOICE_MAX_PCM16_BYTES: usize = 16_000 * 2 * 300;
const MODEL_IDLE_UNLOAD_TIMEOUT: Duration = Duration::from_secs(5 * 60);

#[derive(Debug, Clone, Copy)]
pub struct VoiceModelFileSpec {
    pub filename: &'static str,
    pub approx_bytes: u64,
}

pub const VOICE_MODEL_FILES: &[VoiceModelFileSpec] = &[
    VoiceModelFileSpec {
        filename: "encoder-model.int8.onnx",
        approx_bytes: 652_000_000,
    },
    VoiceModelFileSpec {
        filename: "decoder_joint-model.int8.onnx",
        approx_bytes: 18_200_000,
    },
    VoiceModelFileSpec {
        filename: "nemo128.onnx",
        approx_bytes: 140_000,
    },
    VoiceModelFileSpec {
        filename: "vocab.txt",
        approx_bytes: 94_000,
    },
    VoiceModelFileSpec {
        filename: "config.json",
        approx_bytes: 120,
    },
];

pub fn approx_total_model_bytes() -> u64 {
    VOICE_MODEL_FILES.iter().map(|f| f.approx_bytes).sum()
}

pub fn is_voice_transcription_supported() -> bool {
    !cfg!(all(target_os = "macos", target_arch = "x86_64"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceModelStatus {
    pub model_id: String,
    pub model_name: String,
    pub installed: bool,
    pub loaded: bool,
    pub downloading: bool,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub size_on_disk_bytes: u64,
    pub model_dir: String,
    pub current_file: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceDownloadProgressEvent {
    pub model_id: String,
    pub status: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
    pub current_file: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscriptionResult {
    pub text: String,
    pub duration_ms: u64,
}

#[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
struct LoadedVoiceModel {
    model: ParakeetModel,
    last_used: Instant,
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
struct LoadedVoiceModel {
    last_used: Instant,
}

#[derive(Default)]
struct VoiceDownloadState {
    downloading: bool,
    downloaded_bytes: u64,
    total_bytes: u64,
    current_file: Option<String>,
    error: Option<String>,
    cancel_tx: Option<watch::Sender<bool>>,
}

pub struct VoiceManager {
    models_root: PathBuf,
    base_url: String,
    loaded_model: Arc<TokioMutex<Option<LoadedVoiceModel>>>,
    download_state: Arc<TokioMutex<VoiceDownloadState>>,
    download_lock: Arc<TokioMutex<()>>,
}

impl Default for VoiceManager {
    fn default() -> Self {
        let base = std::env::temp_dir().join("helix-acp");
        Self::new(base)
    }
}

impl VoiceManager {
    pub fn new(data_dir: PathBuf) -> Self {
        Self::with_base_url(data_dir, VOICE_MODEL_DEFAULT_BASE_URL.to_string())
    }

    pub fn with_base_url(data_dir: PathBuf, base_url: String) -> Self {
        Self {
            models_root: data_dir.join("voice").join("models"),
            base_url: base_url.trim_end_matches('/').to_string(),
            loaded_model: Arc::new(TokioMutex::new(None)),
            download_state: Arc::new(TokioMutex::new(VoiceDownloadState::default())),
            download_lock: Arc::new(TokioMutex::new(())),
        }
    }

    pub fn model_dir(&self) -> PathBuf {
        self.models_root.join(VOICE_MODEL_ID)
    }

    fn inspect_installed(&self) -> (bool, u64) {
        let dir = self.model_dir();
        let mut all_present = true;
        let mut total_size = 0u64;
        for spec in VOICE_MODEL_FILES {
            let path = dir.join(spec.filename);
            match std::fs::metadata(&path) {
                Ok(meta) if meta.is_file() && meta.len() > 0 => {
                    total_size = total_size.saturating_add(meta.len());
                }
                _ => {
                    all_present = false;
                }
            }
        }
        (all_present, total_size)
    }

    pub async fn get_status(&self) -> VoiceModelStatus {
        let (installed, size_on_disk_bytes) = self.inspect_installed();
        let loaded = self.loaded_model.lock().await.is_some();
        let dl = self.download_state.lock().await;
        let total_bytes = if dl.total_bytes > 0 {
            dl.total_bytes
        } else if installed {
            size_on_disk_bytes
        } else {
            approx_total_model_bytes()
        };
        let downloaded_bytes = if dl.downloading {
            dl.downloaded_bytes
        } else if installed {
            size_on_disk_bytes
        } else {
            0
        };
        VoiceModelStatus {
            model_id: VOICE_MODEL_ID.to_string(),
            model_name: VOICE_MODEL_NAME.to_string(),
            installed,
            loaded,
            downloading: dl.downloading,
            downloaded_bytes,
            total_bytes,
            size_on_disk_bytes,
            model_dir: self.model_dir().to_string_lossy().to_string(),
            current_file: dl.current_file.clone(),
            error: dl.error.clone(),
        }
    }

    pub async fn cancel_download(&self) -> VoiceModelStatus {
        {
            let dl = self.download_state.lock().await;
            if let Some(tx) = &dl.cancel_tx {
                let _ = tx.send(true);
            }
        }
        self.get_status().await
    }

    pub async fn unload_model(&self) {
        let mut guard = self.loaded_model.lock().await;
        *guard = None;
    }

    pub async fn evict_idle_model(&self) {
        let mut guard = self.loaded_model.lock().await;
        if let Some(loaded) = guard.as_ref() {
            if loaded.last_used.elapsed() >= MODEL_IDLE_UNLOAD_TIMEOUT {
                *guard = None;
            }
        }
    }

    pub async fn delete_model(&self) -> Result<VoiceModelStatus, String> {
        // Cancel any active download first and wait for it to release the lock.
        let _ = self.cancel_download().await;
        let _dl_guard = self.download_lock.lock().await;
        self.unload_model().await;

        let dir = self.model_dir();
        if dir.exists() {
            tokio::fs::remove_dir_all(&dir)
                .await
                .map_err(|e| format!("Failed to delete voice model directory: {}", e))?;
        }
        {
            let mut dl = self.download_state.lock().await;
            dl.downloading = false;
            dl.downloaded_bytes = 0;
            dl.total_bytes = approx_total_model_bytes();
            dl.current_file = None;
            dl.error = None;
            dl.cancel_tx = None;
        }
        Ok(self.get_status().await)
    }

    pub async fn download_model(
        &self,
        event_sink: Arc<dyn EventSink>,
    ) -> Result<VoiceModelStatus, String> {
        let _dl_guard = self.download_lock.lock().await;

        let (already_installed, existing_size) = self.inspect_installed();
        if already_installed {
            emit_progress(
                &event_sink,
                VoiceDownloadProgressEvent {
                    model_id: VOICE_MODEL_ID.to_string(),
                    status: "ready".to_string(),
                    downloaded_bytes: existing_size,
                    total_bytes: existing_size,
                    percent: 100,
                    current_file: None,
                    error: None,
                },
            );
            return Ok(self.get_status().await);
        }

        let dir = self.model_dir();
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(|e| format!("Failed to create voice model directory: {}", e))?;

        cleanup_part_files(&dir).await;

        let (cancel_tx, mut cancel_rx) = watch::channel(false);
        let approx_total = approx_total_model_bytes();
        {
            let mut dl = self.download_state.lock().await;
            dl.downloading = true;
            dl.downloaded_bytes = 0;
            dl.total_bytes = approx_total;
            dl.current_file = None;
            dl.error = None;
            dl.cancel_tx = Some(cancel_tx);
        }

        let client = reqwest::Client::builder()
            .user_agent("helix-acp-voice/1.0")
            .build()
            .map_err(|e| format!("Failed to create HTTP client: {}", e))?;

        let mut completed_bytes: u64 = 0;
        let mut total_bytes: u64 = approx_total;

        // Account for any files already present from a previous interrupted run.
        for spec in VOICE_MODEL_FILES {
            let path = dir.join(spec.filename);
            if let Ok(meta) = std::fs::metadata(&path) {
                if meta.is_file() && meta.len() > 0 {
                    completed_bytes = completed_bytes.saturating_add(meta.len());
                }
            }
        }

        emit_progress(
            &event_sink,
            VoiceDownloadProgressEvent {
                model_id: VOICE_MODEL_ID.to_string(),
                status: "downloading".to_string(),
                downloaded_bytes: completed_bytes,
                total_bytes,
                percent: compute_percent(completed_bytes, total_bytes, false),
                current_file: None,
                error: None,
            },
        );

        let result: Result<(), DownloadFailure> = async {
            for spec in VOICE_MODEL_FILES {
                if *cancel_rx.borrow() {
                    return Err(DownloadFailure::Cancelled);
                }
                let final_path = dir.join(spec.filename);
                if let Ok(meta) = std::fs::metadata(&final_path) {
                    if meta.is_file() && meta.len() > 0 {
                        continue;
                    }
                }

                let url = format!("{}/{}", self.base_url, spec.filename);
                {
                    let mut dl = self.download_state.lock().await;
                    dl.current_file = Some(spec.filename.to_string());
                }

                let resp = client
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| DownloadFailure::Error(format!("Failed to download {}: {}", spec.filename, e)))?;

                if !resp.status().is_success() {
                    return Err(DownloadFailure::Error(format!(
                        "Failed to download {}: HTTP {}",
                        spec.filename,
                        resp.status()
                    )));
                }

                if let Some(content_len) = resp.content_length() {
                    if content_len > 0 {
                        total_bytes = total_bytes
                            .saturating_sub(spec.approx_bytes)
                            .saturating_add(content_len);
                        let mut dl = self.download_state.lock().await;
                        dl.total_bytes = total_bytes;
                    }
                }

                let part_path = dir.join(format!("{}.part", spec.filename));
                let mut file = tokio::fs::File::create(&part_path)
                    .await
                    .map_err(|e| DownloadFailure::Error(format!("Failed to create {}: {}", part_path.display(), e)))?;

                let mut stream = resp.bytes_stream();
                let mut file_downloaded: u64 = 0;
                let mut last_emit = Instant::now();

                loop {
                    tokio::select! {
                        biased;
                        _ = cancel_rx.changed() => {
                            if *cancel_rx.borrow() {
                                drop(file);
                                let _ = tokio::fs::remove_file(&part_path).await;
                                return Err(DownloadFailure::Cancelled);
                            }
                        }
                        chunk = stream.next() => {
                            match chunk {
                                Some(Ok(bytes)) => {
                                    file.write_all(&bytes).await.map_err(|e| {
                                        DownloadFailure::Error(format!("Failed writing {}: {}", spec.filename, e))
                                    })?;
                                    file_downloaded = file_downloaded.saturating_add(bytes.len() as u64);
                                    let current_total = completed_bytes.saturating_add(file_downloaded);
                                    if last_emit.elapsed() >= Duration::from_millis(120) {
                                        last_emit = Instant::now();
                                        {
                                            let mut dl = self.download_state.lock().await;
                                            dl.downloaded_bytes = current_total;
                                            dl.total_bytes = total_bytes.max(current_total);
                                        }
                                        emit_progress(
                                            &event_sink,
                                            VoiceDownloadProgressEvent {
                                                model_id: VOICE_MODEL_ID.to_string(),
                                                status: "downloading".to_string(),
                                                downloaded_bytes: current_total,
                                                total_bytes: total_bytes.max(current_total),
                                                percent: compute_percent(current_total, total_bytes.max(current_total), false),
                                                current_file: Some(spec.filename.to_string()),
                                                error: None,
                                            },
                                        );
                                    }
                                }
                                Some(Err(e)) => {
                                    drop(file);
                                    let _ = tokio::fs::remove_file(&part_path).await;
                                    return Err(DownloadFailure::Error(format!("Network error downloading {}: {}", spec.filename, e)));
                                }
                                None => break,
                            }
                        }
                    }
                }

                file.flush()
                    .await
                    .map_err(|e| DownloadFailure::Error(format!("Failed flushing {}: {}", spec.filename, e)))?;
                drop(file);

                if file_downloaded == 0 {
                    let _ = tokio::fs::remove_file(&part_path).await;
                    return Err(DownloadFailure::Error(format!(
                        "Downloaded {} was empty",
                        spec.filename
                    )));
                }

                tokio::fs::rename(&part_path, &final_path)
                    .await
                    .map_err(|e| DownloadFailure::Error(format!("Failed finalizing {}: {}", spec.filename, e)))?;

                completed_bytes = completed_bytes.saturating_add(file_downloaded);
                {
                    let mut dl = self.download_state.lock().await;
                    dl.downloaded_bytes = completed_bytes;
                    dl.total_bytes = total_bytes.max(completed_bytes);
                }
                emit_progress(
                    &event_sink,
                    VoiceDownloadProgressEvent {
                        model_id: VOICE_MODEL_ID.to_string(),
                        status: "downloading".to_string(),
                        downloaded_bytes: completed_bytes,
                        total_bytes: total_bytes.max(completed_bytes),
                        percent: compute_percent(completed_bytes, total_bytes.max(completed_bytes), false),
                        current_file: Some(spec.filename.to_string()),
                        error: None,
                    },
                );
            }
            Ok(())
        }
        .await;

        match result {
            Ok(()) => {
                let (_, disk_size) = self.inspect_installed();
                {
                    let mut dl = self.download_state.lock().await;
                    dl.downloading = false;
                    dl.downloaded_bytes = disk_size;
                    dl.total_bytes = disk_size;
                    dl.current_file = None;
                    dl.error = None;
                    dl.cancel_tx = None;
                }
                emit_progress(
                    &event_sink,
                    VoiceDownloadProgressEvent {
                        model_id: VOICE_MODEL_ID.to_string(),
                        status: "ready".to_string(),
                        downloaded_bytes: disk_size,
                        total_bytes: disk_size,
                        percent: 100,
                        current_file: None,
                        error: None,
                    },
                );
                Ok(self.get_status().await)
            }
            Err(DownloadFailure::Cancelled) => {
                cleanup_part_files(&dir).await;
                {
                    let mut dl = self.download_state.lock().await;
                    dl.downloading = false;
                    dl.current_file = None;
                    dl.error = None;
                    dl.cancel_tx = None;
                }
                emit_progress(
                    &event_sink,
                    VoiceDownloadProgressEvent {
                        model_id: VOICE_MODEL_ID.to_string(),
                        status: "cancelled".to_string(),
                        downloaded_bytes: completed_bytes,
                        total_bytes,
                        percent: compute_percent(completed_bytes, total_bytes, false),
                        current_file: None,
                        error: None,
                    },
                );
                Err("Voice model download cancelled".to_string())
            }
            Err(DownloadFailure::Error(msg)) => {
                cleanup_part_files(&dir).await;
                {
                    let mut dl = self.download_state.lock().await;
                    dl.downloading = false;
                    dl.current_file = None;
                    dl.error = Some(msg.clone());
                    dl.cancel_tx = None;
                }
                emit_progress(
                    &event_sink,
                    VoiceDownloadProgressEvent {
                        model_id: VOICE_MODEL_ID.to_string(),
                        status: "error".to_string(),
                        downloaded_bytes: completed_bytes,
                        total_bytes,
                        percent: compute_percent(completed_bytes, total_bytes, false),
                        current_file: None,
                        error: Some(msg.clone()),
                    },
                );
                Err(msg)
            }
        }
    }

    pub async fn transcribe_base64_pcm16(
        &self,
        audio_base64: &str,
        sample_rate: u32,
    ) -> Result<VoiceTranscriptionResult, String> {
        let pcm_bytes = base64::engine::general_purpose::STANDARD
            .decode(audio_base64.trim())
            .map_err(|e| format!("Invalid base64 audio payload: {}", e))?;
        self.transcribe_pcm16(&pcm_bytes, sample_rate).await
    }

    pub async fn transcribe_pcm16(
        &self,
        pcm16_bytes: &[u8],
        sample_rate: u32,
    ) -> Result<VoiceTranscriptionResult, String> {
        if sample_rate != VOICE_SAMPLE_RATE_HZ {
            return Err(format!(
                "Unsupported audio sample rate {} Hz (expected {} Hz)",
                sample_rate, VOICE_SAMPLE_RATE_HZ
            ));
        }

        let samples = pcm16_le_to_f32(pcm16_bytes)?;
        let (installed, _) = self.inspect_installed();
        if !installed {
            return Err("Voice model is not downloaded yet".to_string());
        }

        #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
        {
            let _ = samples;
            Err(
                "Local voice dictation (ONNX Runtime) is not supported on Intel macOS (x86_64)."
                    .to_string(),
            )
        }

        #[cfg(not(all(target_os = "macos", target_arch = "x86_64")))]
        {
            let model_dir = self.model_dir();
            let loaded_arc = self.loaded_model.clone();
            let started = Instant::now();

            let text = tokio::task::spawn_blocking(move || -> Result<String, String> {
                let mut guard = loaded_arc.blocking_lock();
                if guard.is_none() {
                    let model = ParakeetModel::load(&model_dir, &Quantization::Int8)
                        .map_err(|e| format!("Failed to load Parakeet voice model: {}", e))?;
                    *guard = Some(LoadedVoiceModel {
                        model,
                        last_used: Instant::now(),
                    });
                }

                let entry = guard.as_mut().expect("model just loaded");
                let params = ParakeetParams::default();
                let result = entry
                    .model
                    .transcribe_with(&samples, &params)
                    .map_err(|e| format!("Voice transcription failed: {}", e))?;
                entry.last_used = Instant::now();
                Ok(result.text.trim().to_string())
            })
            .await
            .map_err(|e| format!("Voice transcription task panicked: {}", e))??;

            Ok(VoiceTranscriptionResult {
                text,
                duration_ms: started.elapsed().as_millis() as u64,
            })
        }
    }
}

enum DownloadFailure {
    Cancelled,
    Error(String),
}

pub fn pcm16_le_to_f32(bytes: &[u8]) -> Result<Vec<f32>, String> {
    if bytes.is_empty() {
        return Err("Audio recording is empty".to_string());
    }
    if bytes.len() % 2 != 0 {
        return Err("Audio PCM16 payload must have an even byte length".to_string());
    }
    if bytes.len() > VOICE_MAX_PCM16_BYTES {
        return Err("Audio recording exceeds the 5 minute maximum length".to_string());
    }
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        let sample = i16::from_le_bytes([chunk[0], chunk[1]]);
        out.push(sample as f32 / 32768.0);
    }
    Ok(out)
}

fn compute_percent(downloaded: u64, total: u64, done: bool) -> u8 {
    if done {
        return 100;
    }
    if total == 0 {
        return 0;
    }
    let raw = ((downloaded.saturating_mul(100)) / total) as u8;
    raw.min(99)
}

fn emit_progress(sink: &Arc<dyn EventSink>, payload: VoiceDownloadProgressEvent) {
    sink.emit("voice-model-progress", json!(payload));
}

async fn cleanup_part_files(dir: &Path) {
    if let Ok(mut entries) = tokio::fs::read_dir(dir).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            if path
                .extension()
                .and_then(|s| s.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("part"))
                .unwrap_or(false)
            {
                let _ = tokio::fs::remove_file(&path).await;
            }
        }
    }
}
