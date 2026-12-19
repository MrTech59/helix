use std::sync::Arc;

use serde_json::{json, Value};
use tokio::sync::broadcast;

pub const DEFAULT_EVENT_HUB_CAPACITY: usize = 4096;

pub trait EventSink: Send + Sync {
    fn emit(&self, event: &str, payload: Value);
}

/// Broadcast hub that serializes events into JSON envelopes (`{"event", "payload"}`)
/// and fans them out to any number of concurrent subscribers (e.g., WebSocket clients).
pub struct EventHub {
    tx: broadcast::Sender<String>,
}

impl EventHub {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity.max(1));
        Self { tx }
    }

    pub fn with_default_capacity() -> Self {
        Self::new(DEFAULT_EVENT_HUB_CAPACITY)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.tx.subscribe()
    }

    pub fn sender(&self) -> broadcast::Sender<String> {
        self.tx.clone()
    }
}

impl Default for EventHub {
    fn default() -> Self {
        Self::with_default_capacity()
    }
}

impl EventSink for EventHub {
    fn emit(&self, event: &str, payload: Value) {
        let msg = json!({
            "event": event,
            "payload": payload,
        })
        .to_string();
        let _ = self.tx.send(msg);
    }
}

/// EventSink that forwards every emitted event to multiple downstream sinks
/// (e.g., both Tauri desktop WebView IPC and the WebSocket `EventHub`).
pub struct FanoutEventSink {
    sinks: Vec<Arc<dyn EventSink>>,
}

impl FanoutEventSink {
    pub fn new(sinks: Vec<Arc<dyn EventSink>>) -> Self {
        Self { sinks }
    }
}

impl EventSink for FanoutEventSink {
    fn emit(&self, event: &str, payload: Value) {
        for sink in &self.sinks {
            sink.emit(event, payload.clone());
        }
    }
}
