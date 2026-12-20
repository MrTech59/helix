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
        visible: bool,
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
        self.navigate_with_visibility(url, false).await
    }

    pub async fn navigate_with_visibility(
        &self,
        url: &str,
        visible: bool,
    ) -> Result<Value, String> {
        match &self.backend {
            CdpClientBackend::Native { driver, session_id } => {
                driver
                    .ensure_open(session_id.clone(), url.to_string(), visible)
                    .await?;
                Ok(json!({ "url": url }))
            }
            CdpClientBackend::WebSocket { .. } => {
                self.send("Page.navigate", json!({ "url": url })).await
            }
        }
    }

    /// Waits briefly after `navigate` until `document.readyState === "complete"`
    /// (and `location.href` has left `about:blank` for HTTP(S) targets), capped
    /// at `timeout` so slow/hanging subresources never stall `browser_open`.
    pub async fn wait_for_document_ready(&self, target_url: &str, timeout: Duration) {
        let deadline = tokio::time::Instant::now() + timeout;
        let lower_target = target_url.to_ascii_lowercase();
        let expects_navigation = lower_target.starts_with("http://")
            || lower_target.starts_with("https://")
            || lower_target.starts_with("file://");
        tokio::time::sleep(Duration::from_millis(150)).await;
        loop {
            let probe = self
                .evaluate(
                    "({ readyState: document.readyState || '', href: location.href || '' })",
                )
                .await;
            match probe {
                Ok(val) => {
                    let ready = val
                        .get("readyState")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let href = val.get("href").and_then(|v| v.as_str()).unwrap_or("");
                    let left_blank =
                        !expects_navigation || (!href.is_empty() && href != "about:blank");
                    if ready.is_empty() || (ready == "complete" && left_blank) {
                        break;
                    }
                }
                Err(_) => break,
            }
            if tokio::time::Instant::now() >= deadline {
                break;
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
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
  document.querySelectorAll('[data-helix-ref]').forEach((n) => n.removeAttribute('data-helix-ref'));
  const nodes = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [role="link"]'));
  const elements = [];
  let idx = 1;
  for (const el of nodes) {
    if (elements.length >= 60) break;
    const isFile = el.tagName.toLowerCase() === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'file';
    const rect = el.getBoundingClientRect();
    if (!isFile && (rect.width <= 0 || rect.height <= 0)) continue;
    const refId = '@e' + idx++;
    el.setAttribute('data-helix-ref', refId);
    const text = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().slice(0, 80);
    elements.push({
      refId,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || el.getAttribute('type') || '',
      text,
      selector: '[data-helix-ref="' + refId + '"]'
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
            r##"(() => {{
  const el = document.querySelector({sel});
  if (!el) return {{ ok: false, error: 'Element not found' }};
  el.scrollIntoView({{ block: 'center', inline: 'center' }});
  const r = el.getBoundingClientRect();
  const x = Math.max(0, Math.round(r.left + r.width / 2));
  const y = Math.max(0, Math.round(r.top + r.height / 2));
  const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  const vh = window.innerHeight || document.documentElement.clientHeight || 720;
  const btnVal = (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes((el.type || '').toLowerCase())) ? (el.value || '') : '';
  const rawTargetText = (
    el.innerText ||
    btnVal ||
    el.getAttribute('aria-label') ||
    el.getAttribute('placeholder') ||
    el.getAttribute('title') ||
    el.getAttribute('name') ||
    ''
  ).replace(/\s+/g, ' ').trim();
  const shortTarget = rawTargetText.length > 26
    ? rawTargetText.slice(0, 25) + '…'
    : rawTargetText;
  const baseLabel = {lbl};
  const actionLabel = shortTarget
    ? (baseLabel === 'Click'
        ? 'Clicking ' + shortTarget
        : baseLabel === 'Type'
          ? 'Typing ' + shortTarget
          : baseLabel + ' ' + shortTarget)
    : (baseLabel === 'Click'
        ? 'Clicking'
        : baseLabel === 'Type'
          ? 'Typing…'
          : baseLabel);
  try {{
    const svgNS = 'http://www.w3.org/2000/svg';
    const svgEl = (tag, attrs) => {{
      const node = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs || {{}})) node.setAttribute(k, v);
      return node;
    }};
    const host = document.documentElement || document.body;
    if (!document.getElementById('helix-agent-cursor-style')) {{
      const st = document.createElement('style');
      st.id = 'helix-agent-cursor-style';
      st.textContent = `
        @keyframes helix-cursor-ripple {{
          0% {{ transform: translate(-50%,-50%) scale(0.25); opacity: 0.92; }}
          100% {{ transform: translate(-50%,-50%) scale(2.8); opacity: 0; }}
        }}
        @keyframes helix-cursor-diamond {{
          0%, 100% {{ transform: rotate(45deg) scale(0.75); opacity: 0.45; }}
          50% {{ transform: rotate(45deg) scale(1.15); opacity: 1; }}
        }}
        @keyframes helix-cursor-aura {{
          0%, 100% {{ filter: drop-shadow(0 2px 5px rgba(15,23,42,0.5)) drop-shadow(0 0 9px rgba(147,51,234,0.85)) drop-shadow(0 0 16px rgba(14,165,233,0.55)); }}
          50% {{ filter: drop-shadow(0 2px 6px rgba(15,23,42,0.55)) drop-shadow(0 0 13px rgba(168,85,247,0.95)) drop-shadow(0 0 22px rgba(14,165,233,0.75)); }}
        }}
        #helix-agent-cursor-label::after {{
          content: attr(data-label);
        }}
      `;
      (document.head || host).appendChild(st);
    }}
    let cur = document.getElementById('helix-agent-cursor');
    if (!cur) {{
      cur = document.createElement('div');
      cur.id = 'helix-agent-cursor';
      cur.setAttribute('aria-hidden', 'true');
      cur.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;transition:left 260ms cubic-bezier(0.22,1,0.36,1),top 260ms cubic-bezier(0.22,1,0.36,1),opacity 300ms ease;';

      const anchor = document.createElement('div');
      anchor.style.cssText = 'position:relative;width:0;height:0;';

      // State A: Prism Aurora Pointer
      const ptrWrap = document.createElement('div');
      ptrWrap.id = 'helix-agent-cursor-pointer';
      ptrWrap.style.cssText = 'position:absolute;left:0;top:0;transition:opacity 220ms ease,transform 220ms ease;';

      const halo = document.createElement('span');
      halo.style.cssText = 'position:absolute;left:-12px;top:-12px;width:28px;height:28px;border-radius:9999px;background:radial-gradient(circle,rgba(147,51,234,0.45) 0%,rgba(14,165,233,0.22) 55%,transparent 75%);';
      ptrWrap.appendChild(halo);

      const ptrSvg = svgEl('svg', {{ width: '28', height: '28', viewBox: '0 0 24 24', fill: 'none' }});
      ptrSvg.style.cssText = 'position:absolute;left:-3px;top:-3px;animation:helix-cursor-aura 2.2s ease-in-out infinite;';
      const defs = svgEl('defs');
      const grad = svgEl('linearGradient', {{ id: 'helixCurGrad', x1: '0', y1: '0', x2: '22', y2: '22', gradientUnits: 'userSpaceOnUse' }});
      grad.appendChild(svgEl('stop', {{ offset: '0%', 'stop-color': '#9333ea' }}));
      grad.appendChild(svgEl('stop', {{ offset: '52%', 'stop-color': '#4f46e5' }}));
      grad.appendChild(svgEl('stop', {{ offset: '100%', 'stop-color': '#0284c7' }}));
      defs.appendChild(grad);
      ptrSvg.appendChild(defs);
      ptrSvg.appendChild(svgEl('path', {{
        d: 'M4 3L19.5 11.2L12.6 13.1L10.2 20L4 3Z',
        fill: 'none',
        stroke: '#0f172a',
        'stroke-width': '3.4',
        'stroke-linejoin': 'round'
      }}));
      ptrSvg.appendChild(svgEl('path', {{
        d: 'M4 3L19.5 11.2L12.6 13.1L10.2 20L4 3Z',
        fill: 'url(#helixCurGrad)',
        stroke: '#ffffff',
        'stroke-width': '1.4',
        'stroke-linejoin': 'round'
      }}));
      ptrWrap.appendChild(ptrSvg);
      anchor.appendChild(ptrWrap);

      // State B: Idle / Thinking 2x2 Prism Aurora Diamonds
      const thinkWrap = document.createElement('div');
      thinkWrap.id = 'helix-agent-cursor-thinking';
      thinkWrap.style.cssText = 'position:absolute;left:-8px;top:-8px;width:16px;height:16px;display:grid;grid-template-columns:repeat(2,6px);grid-template-rows:repeat(2,6px);gap:4px;opacity:0;transform:scale(0.75);transition:opacity 240ms ease,transform 240ms ease;filter:drop-shadow(0 1px 4px rgba(15,23,42,0.45)) drop-shadow(0 0 8px rgba(124,58,237,0.7));';
      const diamondSpecs = [
        {{ bg: '#a855f7', delay: '0ms' }},
        {{ bg: '#38bdf8', delay: '180ms' }},
        {{ bg: '#6366f1', delay: '360ms' }},
        {{ bg: '#c084fc', delay: '540ms' }}
      ];
      for (const spec of diamondSpecs) {{
        const d = document.createElement('span');
        d.style.cssText = 'width:6px;height:6px;border-radius:1.5px;background:' + spec.bg + ';border:0.8px solid rgba(255,255,255,0.85);animation:helix-cursor-diamond 1.1s ease-in-out ' + spec.delay + ' infinite;';
        thinkWrap.appendChild(d);
      }}
      anchor.appendChild(thinkWrap);

      // Frosted Prism Pill (shows contextual action during click/type, morphs to "Thinking…" when idle)
      const lblEl = document.createElement('span');
      lblEl.id = 'helix-agent-cursor-label';
      lblEl.setAttribute('data-label', '');
      lblEl.style.cssText = 'position:absolute;left:22px;top:16px;display:inline-flex;align-items:center;background:linear-gradient(135deg,rgba(15,23,42,0.92),rgba(30,27,75,0.90),rgba(14,116,144,0.86));backdrop-filter:blur(10px);color:#f8fafc;font:600 11px/1.25 system-ui,sans-serif;padding:4px 10px;border-radius:9999px;border:1px solid rgba(167,139,250,0.75);box-shadow:0 4px 16px rgba(15,23,42,0.4),0 0 14px rgba(99,102,241,0.45);white-space:nowrap;opacity:0;transform:translateY(-2px) scale(0.95);transition:left 220ms ease,top 220ms ease,opacity 240ms ease,transform 240ms ease;';
      anchor.appendChild(lblEl);

      cur.appendChild(anchor);
      host.appendChild(cur);
    }}

    cur.style.left = x + 'px';
    cur.style.top = y + 'px';
    cur.style.opacity = '1';

    // Show pointer, hide thinking diamonds while acting
    const ptr = document.getElementById('helix-agent-cursor-pointer');
    const think = document.getElementById('helix-agent-cursor-thinking');
    if (ptr) {{
      ptr.style.opacity = '1';
      ptr.style.transform = 'scale(1)';
    }}
    if (think) {{
      think.style.opacity = '0';
      think.style.transform = 'scale(0.75)';
    }}

    // Dual concentric Prism Aurora click ripples
    const makeRipple = (borderColor, delayMs) => {{
      const rp = document.createElement('div');
      rp.setAttribute('aria-hidden', 'true');
      rp.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;left:' + x + 'px;top:' + y + 'px;width:24px;height:24px;border-radius:9999px;border:2.5px solid ' + borderColor + ';box-shadow:0 0 12px rgba(56,189,248,0.65);animation:helix-cursor-ripple 680ms cubic-bezier(0.16,1,0.3,1) ' + delayMs + 'ms forwards;opacity:0;';
      host.appendChild(rp);
      setTimeout(() => rp.remove(), 750 + delayMs);
    }};
    makeRipple('#7c3aed', 0);
    makeRipple('#38bdf8', 110);

    const lbl = document.getElementById('helix-agent-cursor-label');
    if (lbl) {{
      lbl.setAttribute('data-label', actionLabel);
      lbl.style.left = '22px';
      lbl.style.top = '16px';
      lbl.style.opacity = '1';
      lbl.style.transform = 'translateY(0) scale(1)';
    }}

    window.__helixCursorTimers = window.__helixCursorTimers || {{}};
    if (window.__helixCursorTimers.thinking) clearTimeout(window.__helixCursorTimers.thinking);
    window.__helixCursorTimers.thinking = setTimeout(() => {{
      const p = document.getElementById('helix-agent-cursor-pointer');
      const t = document.getElementById('helix-agent-cursor-thinking');
      const l = document.getElementById('helix-agent-cursor-label');
      if (p) {{
        p.style.opacity = '0';
        p.style.transform = 'scale(0.75)';
      }}
      if (t) {{
        t.style.opacity = '1';
        t.style.transform = 'scale(1)';
      }}
      if (l) {{
        l.setAttribute('data-label', 'Thinking…');
        l.style.left = '16px';
        l.style.top = '-10px';
        l.style.opacity = '1';
        l.style.transform = 'translateY(0) scale(1)';
      }}
    }}, 1100);
  }} catch (_) {{}}
  return {{ ok: true, cursor: {{ x, y, viewportWidth: vw, viewportHeight: vh, label: actionLabel }} }};
}})()"##,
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
        let ok = click_res.get("ok").and_then(|v| v.as_bool()).unwrap_or(true);
        let mut out = json!({
            "ok": ok,
            "cursor": cursor_res.get("cursor").cloned().unwrap_or(Value::Null),
        });
        if !ok {
            let reason = click_res
                .get("error")
                .or_else(|| cursor_res.get("error"))
                .and_then(|v| v.as_str())
                .unwrap_or("Element not found (DOM may have re-rendered; run browser_snapshot to refresh refs)");
            out["error"] = json!(reason);
        }
        Ok(out)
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
        let ok = type_res.get("ok").and_then(|v| v.as_bool()).unwrap_or(true);
        let mut out = json!({
            "ok": ok,
            "cursor": cursor_res.get("cursor").cloned().unwrap_or(Value::Null),
        });
        if !ok {
            let reason = type_res
                .get("error")
                .or_else(|| cursor_res.get("error"))
                .and_then(|v| v.as_str())
                .unwrap_or("Element not found (DOM may have re-rendered; run browser_snapshot to refresh refs)");
            out["error"] = json!(reason);
        }
        Ok(out)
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
