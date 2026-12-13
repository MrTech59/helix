use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use helix_core::browser::NativeBrowserDriver;
use serde_json::Value;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager};

use crate::commands::native_browser_webview_label;

pub struct TauriNativeBrowserDriver {
    app: tauri::AppHandle,
}

impl TauriNativeBrowserDriver {
    pub fn new(app: tauri::AppHandle) -> Self {
        Self { app }
    }

    fn ensure_child_webview(app: &tauri::AppHandle, session_id: &str, url: &str) -> Result<(), String> {
        let trimmed = url.trim();
        let target = if trimmed.is_empty() {
            "about:blank"
        } else {
            trimmed
        };
        let parsed = tauri::Url::parse(target).map_err(|e| format!("Invalid URL: {}", e))?;
        let scheme = parsed.scheme();
        if scheme != "http" && scheme != "https" && target != "about:blank" {
            return Err("Only http:// and https:// URLs are allowed".to_string());
        }

        let label = native_browser_webview_label(session_id);
        let _ = app.emit(
            "native-browser-agent-open",
            serde_json::json!({
                "sessionId": session_id,
                "url": target,
            }),
        );

        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.show();
            if target != "about:blank" {
                webview
                    .navigate(parsed)
                    .map_err(|e| format!("Failed to navigate native webview: {}", e))?;
            }
            return Ok(());
        }

        let window = app
            .get_window("main")
            .ok_or_else(|| "Main window not found".to_string())?;
        let win_w = window
            .inner_size()
            .ok()
            .map(|s| s.width as f64)
            .unwrap_or(1200.0);
        let init_w = 420.0_f64.min((win_w - 40.0).max(200.0));
        let init_x = (win_w - init_w).max(0.0);

        let app_handle = app.clone();
        let nav_session_id = session_id.to_string();
        let builder = tauri::webview::WebviewBuilder::new(
            &label,
            tauri::WebviewUrl::External(parsed),
        )
        .on_navigation(move |nav_url| {
            let _ = app_handle.emit(
                "native-browser-navigated",
                serde_json::json!({
                    "sessionId": nav_session_id,
                    "url": nav_url.as_str(),
                }),
            );
            true
        });

        window
            .add_child(
                builder,
                LogicalPosition::new(init_x, 110.0),
                LogicalSize::new(init_w, 520.0),
            )
            .map_err(|e| format!("Failed to create native browser webview: {}", e))?;

        Ok(())
    }

    async fn ensure_open_on_app(
        app: &tauri::AppHandle,
        session_id: String,
        url: String,
    ) -> Result<(), String> {
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        let app_clone = app.clone();
        app.run_on_main_thread(move || {
            let res = Self::ensure_child_webview(&app_clone, &session_id, &url);
            let _ = tx.send(res);
        })
        .map_err(|e| format!("Failed to dispatch to main thread: {}", e))?;
        rx.await
            .map_err(|_| "Native browser main thread channel closed".to_string())?
    }
}

impl NativeBrowserDriver for TauriNativeBrowserDriver {
    fn ensure_open(
        &self,
        session_id: String,
        url: String,
    ) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send>> {
        let app = self.app.clone();
        Box::pin(async move { Self::ensure_open_on_app(&app, session_id, url).await })
    }

    fn cdp_call(
        &self,
        session_id: String,
        method: String,
        params: Value,
    ) -> Pin<Box<dyn Future<Output = Result<Value, String>> + Send>> {
        let app = self.app.clone();
        Box::pin(async move {
            #[cfg(target_os = "windows")]
            {
                let label = native_browser_webview_label(&session_id);
                if app.get_webview(&label).is_none() {
                    Self::ensure_open_on_app(&app, session_id.clone(), "about:blank".to_string())
                        .await?;
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }

                let webview = app
                    .get_webview(&label)
                    .ok_or_else(|| "Native browser webview is not open".to_string())?;
                let params_str =
                    serde_json::to_string(&params).unwrap_or_else(|_| "{}".to_string());
                let method_clone = method.clone();
                let (tx, rx) = tokio::sync::oneshot::channel::<Result<Value, String>>();

                webview
                    .with_webview(move |platform_webview| {
                        use std::sync::{Arc, Mutex};
                        use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
                        use windows_core::HSTRING;

                        let tx_opt = Arc::new(Mutex::new(Some(tx)));
                        let send_result = move |res: Result<Value, String>| {
                            if let Some(sender) = tx_opt.lock().ok().and_then(|mut g| g.take()) {
                                let _ = sender.send(res);
                            }
                        };

                        unsafe {
                            let controller = platform_webview.controller();
                            let core = match controller.CoreWebView2() {
                                Ok(c) => c,
                                Err(e) => {
                                    send_result(Err(format!("CoreWebView2 error: {}", e)));
                                    return;
                                }
                            };

                            let m_h = HSTRING::from(&method_clone);
                            let p_h = HSTRING::from(&params_str);
                            let send_cb = send_result.clone();
                            let handler = CallDevToolsProtocolMethodCompletedHandler::create(
                                Box::new(move |hr, json_str| {
                                    if let Err(e) = hr {
                                        send_cb(Err(format!("WebView2 CDP error: {}", e)));
                                        return Ok(());
                                    }
                                    let parsed = if json_str.trim().is_empty() {
                                        Value::Null
                                    } else {
                                        serde_json::from_str(&json_str).unwrap_or(Value::Null)
                                    };
                                    send_cb(Ok(parsed));
                                    Ok(())
                                }),
                            );

                            if let Err(e) = core.CallDevToolsProtocolMethod(&m_h, &p_h, &handler) {
                                send_result(Err(format!(
                                    "CallDevToolsProtocolMethod({}) failed: {}",
                                    method_clone, e
                                )));
                            }
                        }
                    })
                    .map_err(|e| format!("Failed to access WebView2: {}", e))?;

                tokio::time::timeout(Duration::from_secs(15), rx)
                    .await
                    .map_err(|_| format!("Native WebView2 CDP timed out waiting for {}", method))?
                    .map_err(|_| "Native WebView2 CDP response channel closed".to_string())?
            }
            #[cfg(not(target_os = "windows"))]
            {
                let _ = (app, session_id, method, params);
                Err("Native WebView CDP is only supported on Windows".to_string())
            }
        })
    }

    fn close(
        &self,
        session_id: String,
    ) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send>> {
        let app = self.app.clone();
        Box::pin(async move {
            let label = native_browser_webview_label(&session_id);
            if let Some(webview) = app.get_webview(&label) {
                let _ = webview.close();
            }
            Ok(())
        })
    }
}
