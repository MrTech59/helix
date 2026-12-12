use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::acp::protocol::*;
use crate::acp::transports::{
    HttpSseTransport, StdioTransport, Transport, TransportError, WebSocketTransport,
};

pub struct AcpClient {
    transport: Arc<dyn Transport>,
    next_id: AtomicU64,
}

impl AcpClient {
    pub async fn stdio(command: String, args: Vec<String>) -> Result<Self, TransportError> {
        let transport = StdioTransport::spawn(command, args).await?;
        Ok(Self::new(Arc::new(transport)))
    }

    pub async fn websocket(url: String) -> Result<Self, TransportError> {
        let transport = WebSocketTransport::connect(url).await?;
        Ok(Self::new(Arc::new(transport)))
    }

    pub async fn http_sse(base_url: String) -> Result<Self, TransportError> {
        let transport = HttpSseTransport::connect(base_url).await?;
        Ok(Self::new(Arc::new(transport)))
    }

    fn new(transport: Arc<dyn Transport>) -> Self {
        Self {
            transport,
            next_id: AtomicU64::new(1),
        }
    }

    fn next_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::SeqCst)
    }

    pub async fn initialize(&self) -> Result<InitializeResult, TransportError> {
        let id = self.next_id();
        let req = JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id,
            method: "initialize".to_string(),
            params: Some(InitializeParams::default_for("helix")),
        };
        let request = serde_json::to_string(&req)?;
        let response = self.transport.request_response(request).await?;
        let resp: JsonRpcResponse<InitializeResult> = serde_json::from_str(&response)?;
        match (resp.result, resp.error) {
            (Some(r), _) => Ok(r),
            (_, Some(e)) => Err(TransportError::Agent(e.message)),
            _ => Err(TransportError::NoResponse),
        }
    }

    pub async fn session_new(&self) -> Result<String, TransportError> {
        let id = self.next_id();
        let req = JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id,
            method: "session/new".to_string(),
            params: Some(SessionNewParams::default()),
        };
        let request = serde_json::to_string(&req)?;
        let response = self.transport.request_response(request).await?;
        let resp: JsonRpcResponse<SessionNewResult> = serde_json::from_str(&response)?;
        match (resp.result, resp.error) {
            (Some(r), _) => Ok(r.session_id),
            (_, Some(e)) => Err(TransportError::Agent(e.message)),
            _ => Err(TransportError::NoResponse),
        }
    }

    pub async fn prompt(
        &self,
        session_id: String,
        content: String,
    ) -> Result<SessionPromptResult, TransportError> {
        let id = self.next_id();
        let req = JsonRpcRequest {
            jsonrpc: "2.0".to_string(),
            id,
            method: "session/prompt".to_string(),
            params: Some(SessionPromptParams {
                session_id,
                content,
            }),
        };
        let request = serde_json::to_string(&req)?;
        let response = self.transport.request_response(request).await?;
        let resp: JsonRpcResponse<SessionPromptResult> = serde_json::from_str(&response)?;
        match (resp.result, resp.error) {
            (Some(r), _) => Ok(r),
            (_, Some(e)) => Err(TransportError::Agent(e.message)),
            _ => Err(TransportError::NoResponse),
        }
    }

    pub async fn recv_update(&self) -> Result<Option<SessionUpdate>, TransportError> {
        match self.transport.recv().await? {
            Some(line) => {
                // Try to parse as a session/update notification.
                if let Ok(notif) =
                    serde_json::from_str::<JsonRpcNotification<SessionUpdate>>(&line)
                {
                    if notif.method == "session/update" {
                        return Ok(notif.params);
                    }
                }
                Ok(None)
            }
            None => Ok(None),
        }
    }

    pub async fn cancel(&self, session_id: String) -> Result<(), TransportError> {
        let notif = JsonRpcNotification {
            jsonrpc: "2.0".to_string(),
            method: "session/cancel".to_string(),
            params: Some(SessionCancelParams { session_id }),
        };
        let message = serde_json::to_string(&notif)?;
        self.transport.send(message).await?;
        Ok(())
    }

    pub async fn close(&self) -> Result<(), TransportError> {
        self.transport.close().await
    }
}
