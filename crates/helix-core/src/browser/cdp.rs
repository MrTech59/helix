use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio::sync::Mutex as TokioMutex;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

type WsStream = WebSocketStream<MaybeTlsStream<TcpStream>>;

pub trait NativeBrowserDriver: Send + Sync {
    fn ensure_open(
        &self,
        session_id: String,
        url: String,
    ) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send>>;

    fn cdp_call(
        &self,
        session_id: String,
        method: String,
        params: Value,
    ) -> Pin<Box<dyn Future<Output = Result<Value, String>> + Send>>;

    fn close(
        &self,
        session_id: String,
    ) -> Pin<Box<dyn Future<Output = Result<(), String>> + Send>>;
}

enum CdpClientBackend {
    WebSocket {
        stream: TokioMutex<WsStream>,
        next_id: AtomicU64,
    },
    Native {
        driver: Arc<dyn NativeBrowserDriver>,
        session_id: String,
    },
}

pub struct CdpClient {
    backend: CdpClientBackend,
}

impl CdpClient {
    pub async fn connect(ws_url: &str) -> Result<Self, String> {
        let (ws_stream, _) = connect_async(ws_url)
            .await
            .map_err(|e| format!("Failed to connect CDP WebSocket ({}): {}", ws_url, e))?;
        Ok(Self {
            backend: CdpClientBackend::WebSocket {
                stream: TokioMutex::new(ws_stream),
                next_id: AtomicU64::new(1),
            },
        })
    }

    pub fn from_native(driver: Arc<dyn NativeBrowserDriver>, session_id: String) -> Self {
        Self {
            backend: CdpClientBackend::Native { driver, session_id },
        }
    }

    pub fn is_native(&self) -> bool {
        matches!(self.backend, CdpClientBackend::Native { .. })
    }

    pub async fn send(&self, method: &str, params: Value) -> Result<Value, String> {
        match &self.backend {
            CdpClientBackend::Native { driver, session_id } => {
                driver
                    .cdp_call(session_id.clone(), method.to_string(), params)
                    .await
            }
            CdpClientBackend::WebSocket { stream, next_id } => {
                let id = next_id.fetch_add(1, Ordering::SeqCst);
                let payload = json!({
                    "id": id,
                    "method": method,
                    "params": params,
                });
                let mut ws = stream.lock().await;
                ws.send(Message::Text(payload.to_string().into()))
                    .await
                    .map_err(|e| format!("CDP send error ({}): {}", method, e))?;

                let read_fut = async {
                    while let Some(frame) = ws.next().await {
                        let msg =
                            frame.map_err(|e| format!("CDP read error ({}): {}", method, e))?;
                        match msg {
                            Message::Text(txt) => {
                                let parsed: Value = serde_json::from_str(&txt)
                                    .map_err(|e| format!("CDP JSON parse error: {}", e))?;
                                if parsed.get("id").and_then(|v| v.as_u64()) == Some(id) {
                                    if let Some(err) = parsed.get("error") {
                                        let err_msg = err
                                            .get("message")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or("Unknown CDP error");
                                        return Err(format!("CDP {} failed: {}", method, err_msg));
                                    }
                                    return Ok(parsed.get("result").cloned().unwrap_or(Value::Null));
                                }
                            }
                            Message::Close(_) => {
                                return Err(format!(
                                    "CDP WebSocket closed while waiting for {}",
                                    method
                                ));
                            }
                            _ => {}
                        }
                    }
                    Err(format!("CDP stream ended while waiting for {}", method))
                };

                tokio::time::timeout(Duration::from_secs(15), read_fut)
                    .await
                    .map_err(|_| format!("CDP request timed out waiting for {}", method))?
            }
        }
    }

    pub async fn enable(&self) -> Result<(), String> {
        if self.is_native() {
            return Ok(());
        }
        let _ = self.send("Page.enable", json!({})).await?;
        let _ = self.send("Runtime.enable", json!({})).await?;
        let _ = self.send("DOM.enable", json!({})).await?;
        Ok(())
    }

    pub async fn navigate(&self, url: &str) -> Result<Value, String> {
        match &self.backend {
            CdpClientBackend::Native { driver, session_id } => {
                driver.ensure_open(session_id.clone(), url.to_string()).await?;
                Ok(json!({ "url": url }))
            }
            CdpClientBackend::WebSocket { .. } => {
                self.send("Page.navigate", json!({ "url": url })).await
            }
        }
    }

    pub async fn evaluate(&self, expression: &str) -> Result<Value, String> {
        let res = self
            .send(
                "Runtime.evaluate",
                json!({
                    "expression": expression,
                    "returnByValue": true,
                    "awaitPromise": true,
                }),
            )
            .await?;
        if let Some(exc) = res.get("exceptionDetails") {
            let desc = exc
                .pointer("/exception/description")
                .or_else(|| exc.get("text"))
                .and_then(|v| v.as_str())
                .unwrap_or("JS evaluation exception");
            return Err(desc.to_string());
        }
        Ok(res
            .pointer("/result/value")
            .cloned()
            .unwrap_or(Value::Null))
    }

    pub async fn capture_screenshot(&self) -> Result<String, String> {
        let res = self
            .send("Page.captureScreenshot", json!({ "format": "png" }))
            .await?;
        res.get("data")
            .and_then(|v| v.as_str())
            .map(String::from)
            .ok_or_else(|| "CDP Page.captureScreenshot returned no data".to_string())
    }

    pub async fn go_back(&self) -> Result<bool, String> {
        let hist = self.send("Page.getNavigationHistory", json!({})).await?;
        let idx = hist
            .get("currentIndex")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        if idx <= 0 {
            return Ok(false);
        }
        if let Some(entry_id) = hist
            .pointer(&format!("/entries/{}/id", idx - 1))
            .and_then(|v| v.as_i64())
        {
            self.send(
                "Page.navigateToHistoryEntry",
                json!({ "entryId": entry_id }),
            )
            .await?;
            return Ok(true);
        }
        Ok(false)
    }

    pub async fn go_forward(&self) -> Result<bool, String> {
        let hist = self.send("Page.getNavigationHistory", json!({})).await?;
        let idx = hist
            .get("currentIndex")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        let len = hist
            .get("entries")
            .and_then(|v| v.as_array())
            .map(|a| a.len() as i64)
            .unwrap_or(0);
        if idx + 1 >= len {
            return Ok(false);
        }
        if let Some(entry_id) = hist
            .pointer(&format!("/entries/{}/id", idx + 1))
            .and_then(|v| v.as_i64())
        {
            self.send(
                "Page.navigateToHistoryEntry",
                json!({ "entryId": entry_id }),
            )
            .await?;
            return Ok(true);
        }
        Ok(false)
    }

    pub async fn reload(&self) -> Result<(), String> {
        let _ = self.send("Page.reload", json!({})).await?;
        Ok(())
    }

    pub async fn snapshot_dom(&self) -> Result<Value, String> {
        let script = r#"(() => {
  const esc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : s.replace(/([^\w-])/g, '\\$1');
  const selectorFor = (el) => {
    if (el.id) return '#' + esc(el.id);
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== 'html') {
      let part = cur.tagName.toLowerCase();
      if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter(c => c.tagName === cur.tagName);
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };
  const nodes = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [role="link"]'));
  const elements = [];
  let idx = 1;
  for (const el of nodes) {
    if (elements.length >= 60) break;
    const isFile = el.tagName.toLowerCase() === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'file';
    const rect = el.getBoundingClientRect();
    if (!isFile && (rect.width <= 0 || rect.height <= 0)) continue;
    const text = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().slice(0, 80);
    elements.push({
      refId: '@e' + idx++,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || el.getAttribute('type') || '',
      text,
      selector: selectorFor(el)
    });
  }
  const textExcerpt = (document.body && document.body.innerText ? document.body.innerText : '').trim().slice(0, 1500);
  return { url: location.href, title: document.title || '', textExcerpt, elements };
})()"#;
        self.evaluate(script).await
    }

    pub async fn highlight_cursor_on_selector(
        &self,
        selector: &str,
        label: &str,
    ) -> Result<Value, String> {
        let sel_json = serde_json::to_string(selector).map_err(|e| e.to_string())?;
        let label_json = serde_json::to_string(label).map_err(|e| e.to_string())?;
        let script = format!(
            r#"(() => {{
  const el = document.querySelector({sel});
  if (!el) return {{ ok: false, error: 'Element not found' }};
  el.scrollIntoView({{ block: 'center', inline: 'center' }});
  const r = el.getBoundingClientRect();
  const x = Math.max(0, Math.round(r.left + r.width / 2));
  const y = Math.max(0, Math.round(r.top + r.height / 2));
  const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  const vh = window.innerHeight || document.documentElement.clientHeight || 720;
  let cur = document.getElementById('helix-agent-cursor');
  if (!cur) {{
    cur = document.createElement('div');
    cur.id = 'helix-agent-cursor';
    cur.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;transform:translate(-50%,-50%);display:flex;align-items:center;gap:6px;transition:left 120ms ease,top 120ms ease;';
    cur.innerHTML = '<span style="width:14px;height:14px;border-radius:9999px;background:#3b82f6;border:2px solid #fff;box-shadow:0 0 0 4px rgba(59,130,246,0.35);"></span><span id="helix-agent-cursor-label" style="background:#111827;color:#fff;font:600 11px/1.2 system-ui,sans-serif;padding:2px 6px;border-radius:4px;border:1px solid #3b82f6;"></span>';
    (document.body || document.documentElement).appendChild(cur);
  }}
  cur.style.left = x + 'px';
  cur.style.top = y + 'px';
  const lbl = document.getElementById('helix-agent-cursor-label');
  if (lbl) lbl.textContent = {lbl};
  return {{ ok: true, cursor: {{ x, y, viewportWidth: vw, viewportHeight: vh, label: {lbl} }} }};
}})()"#,
            sel = sel_json,
            lbl = label_json
        );
        self.evaluate(&script).await
    }

    pub async fn click_selector(&self, selector: &str) -> Result<Value, String> {
        let cursor_res = self.highlight_cursor_on_selector(selector, "Click").await?;
        let sel_json = serde_json::to_string(selector).map_err(|e| e.to_string())?;
        let script = format!(
            r#"(() => {{
  const el = document.querySelector({sel});
  if (!el) return {{ ok: false, error: 'Element not found' }};
  el.scrollIntoView({{ block: 'center', inline: 'center' }});
  el.click();
  return {{ ok: true }};
}})()"#,
            sel = sel_json
        );
        let click_res = self.evaluate(&script).await?;
        Ok(json!({
            "ok": click_res.get("ok").and_then(|v| v.as_bool()).unwrap_or(true),
            "cursor": cursor_res.get("cursor").cloned().unwrap_or(Value::Null),
        }))
    }

    pub async fn type_selector(
        &self,
        selector: &str,
        text: &str,
        submit: bool,
    ) -> Result<Value, String> {
        let cursor_res = self.highlight_cursor_on_selector(selector, "Type").await?;
        let sel_json = serde_json::to_string(selector).map_err(|e| e.to_string())?;
        let text_json = serde_json::to_string(text).map_err(|e| e.to_string())?;
        let script = format!(
            r#"(() => {{
  const el = document.querySelector({sel});
  if (!el) return {{ ok: false, error: 'Element not found' }};
  el.focus();
  el.value = {txt};
  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  if ({sub}) {{
    if (el.form) {{
      if (typeof el.form.requestSubmit === 'function') el.form.requestSubmit();
      else el.form.submit();
    }} else {{
      el.dispatchEvent(new KeyboardEvent('keydown', {{ key: 'Enter', bubbles: true }}));
    }}
  }}
  return {{ ok: true }};
}})()"#,
            sel = sel_json,
            txt = text_json,
            sub = if submit { "true" } else { "false" }
        );
        let type_res = self.evaluate(&script).await?;
        Ok(json!({
            "ok": type_res.get("ok").and_then(|v| v.as_bool()).unwrap_or(true),
            "cursor": cursor_res.get("cursor").cloned().unwrap_or(Value::Null),
        }))
    }

    pub async fn set_file_input_files(
        &self,
        selector: &str,
        files: &[String],
    ) -> Result<Value, String> {
        let cursor_res = self.highlight_cursor_on_selector(selector, "Upload").await?;
        let doc = self.send("DOM.getDocument", json!({ "depth": 0 })).await?;
        let root_id = doc
            .pointer("/root/nodeId")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| "DOM.getDocument returned no root nodeId".to_string())?;
        let qres = self
            .send(
                "DOM.querySelector",
                json!({ "nodeId": root_id, "selector": selector }),
            )
            .await?;
        let node_id = qres
            .get("nodeId")
            .and_then(|v| v.as_i64())
            .filter(|id| *id > 0)
            .ok_or_else(|| format!("File input '{}' not found", selector))?;
        self.send(
            "DOM.setFileInputFiles",
            json!({ "nodeId": node_id, "files": files }),
        )
        .await?;
        Ok(json!({
            "ok": true,
            "files": files,
            "cursor": cursor_res.get("cursor").cloned().unwrap_or(Value::Null),
        }))
    }

    pub async fn scroll(&self, direction: &str, amount: i64) -> Result<Value, String> {
        let (dx, dy) = match direction.trim().to_ascii_lowercase().as_str() {
            "up" => (0, -amount),
            "left" => (-amount, 0),
            "right" => (amount, 0),
            _ => (0, amount),
        };
        let script = format!("window.scrollBy({}, {}); ({{ x: window.scrollX, y: window.scrollY }})", dx, dy);
        self.evaluate(&script).await
    }

    pub async fn click_at_ratio(&self, x_ratio: f64, y_ratio: f64) -> Result<Value, String> {
        let dims = self
            .evaluate("({ w: window.innerWidth || 1280, h: window.innerHeight || 720 })")
            .await?;
        let vw = dims.get("w").and_then(|v| v.as_f64()).unwrap_or(1280.0);
        let vh = dims.get("h").and_then(|v| v.as_f64()).unwrap_or(720.0);
        let x = (x_ratio.clamp(0.0, 1.0) * vw).round();
        let y = (y_ratio.clamp(0.0, 1.0) * vh).round();

        let _ = self
            .send(
                "Input.dispatchMouseEvent",
                json!({
                    "type": "mousePressed",
                    "button": "left",
                    "clickCount": 1,
                    "x": x,
                    "y": y,
                }),
            )
            .await?;
        let _ = self
            .send(
                "Input.dispatchMouseEvent",
                json!({
                    "type": "mouseReleased",
                    "button": "left",
                    "clickCount": 1,
                    "x": x,
                    "y": y,
                }),
            )
            .await?;

        Ok(json!({
            "ok": true,
            "cursor": {
                "x": x,
                "y": y,
                "viewportWidth": vw,
                "viewportHeight": vh,
                "label": "Click"
            }
        }))
    }

    pub async fn send_key(&self, key: &str, text: Option<&str>) -> Result<(), String> {
        if let Some(txt) = text.filter(|s| !s.is_empty()) {
            let _ = self
                .send("Input.insertText", json!({ "text": txt }))
                .await?;
            return Ok(());
        }
        let (code, vk) = match key {
            "Enter" => ("Enter", 13),
            "Backspace" => ("Backspace", 8),
            "Tab" => ("Tab", 9),
            "Escape" => ("Escape", 27),
            "Delete" => ("Delete", 46),
            "ArrowLeft" => ("ArrowLeft", 37),
            "ArrowUp" => ("ArrowUp", 38),
            "ArrowRight" => ("ArrowRight", 39),
            "ArrowDown" => ("ArrowDown", 40),
            other => (other, 0),
        };
        let _ = self
            .send(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyDown",
                    "key": key,
                    "code": code,
                    "windowsVirtualKeyCode": vk,
                }),
            )
            .await?;
        let _ = self
            .send(
                "Input.dispatchKeyEvent",
                json!({
                    "type": "keyUp",
                    "key": key,
                    "code": code,
                    "windowsVirtualKeyCode": vk,
                }),
            )
            .await?;
        Ok(())
    }

    pub async fn capture_rect_screenshot(
        &self,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    ) -> Result<String, String> {
        let res = self
            .send(
                "Page.captureScreenshot",
                json!({
                    "format": "png",
                    "clip": {
                        "x": x.max(0.0),
                        "y": y.max(0.0),
                        "width": width.clamp(1.0, 600.0),
                        "height": height.clamp(1.0, 300.0),
                        "scale": 1
                    }
                }),
            )
            .await?;
        res.get("data")
            .and_then(|v| v.as_str())
            .map(String::from)
            .ok_or_else(|| "CDP cropped captureScreenshot returned no data".to_string())
    }

    pub async fn pick_element(&self) -> Result<Value, String> {
        let script = r#"new Promise((resolve) => {
  for (const oldId of ['helix-element-picker-box', 'helix-element-picker-tip', 'helix-element-picker-popover']) {
    const oldEl = document.getElementById(oldId);
    if (oldEl) oldEl.remove();
  }

  const esc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : s.replace(/([^\w-])/g, '\\$1');
  const selectorFor = (el) => {
    if (el.id) return '#' + esc(el.id);
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) {
      return el.tagName.toLowerCase() + '[aria-label="' + aria.replace(/"/g, '\\"') + '"]';
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== 'html') {
      let part = cur.tagName.toLowerCase();
      if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter(c => c.tagName === cur.tagName);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };

  const box = document.createElement('div');
  box.id = 'helix-element-picker-box';
  box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #3b82f6;background:rgba(59,130,246,0.14);border-radius:4px;display:none;';
  const tip = document.createElement('div');
  tip.id = 'helix-element-picker-tip';
  tip.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#111827;color:#fff;font:600 11px/1.3 system-ui,sans-serif;padding:3px 7px;border-radius:4px;border:1px solid #3b82f6;display:none;max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  (document.body || document.documentElement).appendChild(box);
  (document.body || document.documentElement).appendChild(tip);

  let popover = null;

  const stopPickingListeners = () => {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
  };

  const cleanupAll = () => {
    stopPickingListeners();
    box.remove();
    tip.remove();
    if (popover) popover.remove();
  };

  const onMove = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === box || el === tip) return;
    const r = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    tip.style.display = 'block';
    tip.textContent = selectorFor(el);
    tip.style.left = Math.max(4, Math.min(window.innerWidth - 200, r.left)) + 'px';
    tip.style.top = Math.max(4, r.top - 24) + 'px';
  };

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    stopPickingListeners();
    tip.remove();
    if (!el) {
      cleanupAll();
      resolve({ picked: false });
      return;
    }

    const r = el.getBoundingClientRect();
    const meta = {
      tag: el.tagName.toLowerCase(),
      selector: selectorFor(el),
      text: (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 120),
      url: location.href,
      title: document.title || '',
      rect: {
        x: Math.max(0, Math.round(r.left - 8)),
        y: Math.max(0, Math.round(r.top - 8)),
        width: Math.max(1, Math.round(r.width + 16)),
        height: Math.max(1, Math.round(r.height + 16)),
      },
    };

    popover = document.createElement('div');
    popover.id = 'helix-element-picker-popover';
    const left = Math.max(8, Math.min(window.innerWidth - 296, r.left));
    const top = (r.bottom + 96 < window.innerHeight) ? (r.bottom + 8) : Math.max(8, r.top - 96);
    popover.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:288px;z-index:2147483647;background:#18181b;border:1px solid #3f3f46;border-radius:12px;padding:10px;box-shadow:0 12px 32px rgba(0,0,0,0.55);font-family:system-ui,sans-serif;color:#f4f4f5;`;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Add a comment...';
    input.style.cssText = 'width:100%;box-sizing:border-box;background:#27272a;border:1px solid #3f3f46;border-radius:8px;padding:7px 10px;color:#fff;font-size:13px;outline:none;margin-bottom:8px;';

    const footer = document.createElement('div');
    footer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = 'background:transparent;border:none;color:#a1a1aa;font-size:12px;cursor:pointer;padding:4px 6px;';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = 'Add Comment';
    addBtn.style.cssText = 'background:#2563eb;border:none;color:#fff;font-size:12px;font-weight:600;border-radius:9999px;padding:6px 14px;cursor:pointer;';

    const finish = (accepted) => {
      const comment = input.value.trim();
      cleanupAll();
      if (!accepted) {
        resolve({ picked: false });
      } else {
        resolve({ picked: true, ...meta, comment });
      }
    };

    cancelBtn.addEventListener('click', (ev) => { ev.stopPropagation(); finish(false); });
    addBtn.addEventListener('click', (ev) => { ev.stopPropagation(); finish(true); });
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });

    footer.appendChild(cancelBtn);
    footer.appendChild(addBtn);
    popover.appendChild(input);
    popover.appendChild(footer);
    (document.body || document.documentElement).appendChild(popover);
    setTimeout(() => input.focus(), 0);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cleanupAll();
      resolve({ picked: false });
    }
  };

  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
})"#;
        self.evaluate(script).await
    }
}
