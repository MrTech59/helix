#!/usr/bin/env node
/**
 * Automated Real Helix UI Capture Script (Chrome CDP + QA Mock Server)
 *
 * Boots `scripts/qa-mock-server.mjs` against the built real Helix frontend (`dist/`),
 * launches headless Chrome/Edge via CDP at 2x HiDPI resolution, drives the REAL
 * Helix UI through Advanced Mode, Simple Mode, Active Workstreams drawer, and
 * Save-to-Memory states, and writes:
 *   - promo/public/media/real-ui/*.png  (pixel-perfect 2x Retina screenshots)
 *   - promo/public/media/real-ui/manifest.json (dimensions + exact normalized
 *     bounding boxes for the real Simple | Advanced toggle buttons)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROMO_DIR = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(PROMO_DIR, "..");
const OUT_DIR = path.join(PROMO_DIR, "public", "media", "real-ui");
const QA_SERVER_SCRIPT = path.join(REPO_ROOT, "scripts", "qa-mock-server.mjs");

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter(Boolean);

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }

  // Fallback: Remotion's bundled chrome-headless-shell
  const remotionDir = path.join(PROMO_DIR, "node_modules", ".remotion");
  if (fs.existsSync(remotionDir)) {
    const stack = [remotionDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (/chrome-headless-shell(\.exe)?$/i.test(entry.name)) return full;
      }
    }
  }

  throw new Error(
    "Could not find Chrome, Edge, or Remotion chrome-headless-shell for real UI capture.",
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startQaServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [QA_SERVER_SCRIPT, "--port", String(port)], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`QA mock server timed out starting on port ${port}.\n${stderr}`));
    }, 15000);

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      if (text.includes("QA_SERVER_READY")) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0 && code !== null) {
        reject(new Error(`QA mock server exited early (${code}): ${stderr}`));
      }
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description ?? ""}`,
      );
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function launchChromeCdp(chromeBin, debugPort) {
  const userDataDir = path.join(os.tmpdir(), `helix-promo-cdp-${process.pid}-${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });

  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--force-color-profile=srgb",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ];
  const proc = spawn(chromeBin, args, { stdio: ["ignore", "pipe", "pipe"] });

  let wsUrl = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const pages = await res.json();
      const target = pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
      if (target) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // still booting
    }
    await sleep(150);
  }
  if (!wsUrl) {
    proc.kill();
    throw new Error("Timed out waiting for Chrome CDP endpoint.");
  }

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  return { proc, cdp, userDataDir };
}

async function setViewport(cdp, width, height, deviceScaleFactor = 2) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor,
    mobile: width < 640,
  });
}

async function capturePng(cdp, filename) {
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
  });
  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, Buffer.from(data, "base64"));
  return outPath;
}

async function clickButtonByText(cdp, exactOrRegex, { partial = false } = {}) {
  const clicked = await cdp.eval(`(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const target = buttons.find((b) => {
      const text = (b.textContent || '').trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      const title = (b.getAttribute('title') || '').trim();
      const hay = [text, aria, title].filter(Boolean);
      if (${JSON.stringify(partial)}) {
        return hay.some((s) => s.toLowerCase().includes(${JSON.stringify(exactOrRegex.toLowerCase())}));
      }
      return hay.some((s) => s.toLowerCase() === ${JSON.stringify(exactOrRegex.toLowerCase())});
    });
    if (!target) return null;
    target.click();
    return (target.textContent || target.getAttribute('aria-label') || 'clicked').trim();
  })()`);
  return clicked;
}

async function measureToggleRects(cdp, viewportW, viewportH) {
  return await cdp.eval(`(() => {
    const findBtn = (label) => Array.from(document.querySelectorAll('button')).find(
      (b) => (b.textContent || '').trim().toLowerCase() === label
    );
    const simpleBtn = findBtn('simple');
    const advBtn = findBtn('advanced');
    const norm = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: Number((r.left / ${viewportW}).toFixed(4)),
        y: Number((r.top / ${viewportH}).toFixed(4)),
        w: Number((r.width / ${viewportW}).toFixed(4)),
        h: Number((r.height / ${viewportH}).toFixed(4)),
        cx: Number(((r.left + r.width / 2) / ${viewportW}).toFixed(4)),
        cy: Number(((r.top + r.height / 2) / ${viewportH}).toFixed(4)),
      };
    };
    return { simple: norm(simpleBtn), advanced: norm(advBtn) };
  })()`);
}

async function waitForAppReady(cdp) {
  for (let i = 0; i < 40; i++) {
    const ready = await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns.some((b) => (b.textContent || '').trim() === 'Simple');
    })()`);
    if (ready) return;
    await sleep(250);
  }
  throw new Error("Timed out waiting for Helix UI to render.");
}

async function hideInstallButton(cdp) {
  await cdp.eval(`(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    for (const b of btns) {
      if ((b.textContent || '').trim().toLowerCase() === 'install') {
        b.style.display = 'none';
      }
    }
  })()`);
}

async function captureSuite(cdp, baseUrl, { width, height, prefix }) {
  await setViewport(cdp, width, height, 2);
  await cdp.send("Page.navigate", { url: baseUrl });
  await waitForAppReady(cdp);
  await sleep(600);

  // Dismiss First-Run Setup Wizard if visible
  const skipped = await clickButtonByText(cdp, "Skip setup");
  if (skipped) await sleep(500);

  // Hide the PWA "Install" button in the TitleBar for cleaner social framing
  await hideInstallButton(cdp);
  await sleep(150);

  // Ensure Advanced Mode is active first
  await clickButtonByText(cdp, "Advanced");
  await sleep(500);

  // On desktop, make sure sidebar is open and expand projects for authentic Advanced Mode density
  if (width >= 1000) {
    const sidebarOpen = await cdp.eval(`(() => {
      return !!document.querySelector('aside, [data-testid="sidebar"]') ||
        Array.from(document.querySelectorAll('button')).some((b) => (b.textContent || '').includes('New chat'));
    })()`);
    if (!sidebarOpen) {
      await clickButtonByText(cdp, "Toggle sidebar");
      await sleep(400);
    }
    // Expand QUICK CHATS and "3 workstreams" in the left sidebar, then open the 4 active sessions
    await cdp.eval(`(() => {
      const clickSidebarMatch = (needle) => {
        const btns = Array.from(document.querySelectorAll('aside button, nav button, button'));
        const el = btns.find((b) => {
          const r = b.getBoundingClientRect();
          return r.left < 280 && (b.textContent || '').toLowerCase().includes(needle);
        });
        if (el) { el.click(); return true; }
        return false;
      };
      clickSidebarMatch('quick chats');
      setTimeout(() => clickSidebarMatch('3 workstreams'), 120);
    })()`);
    await sleep(500);

    // Click the existing Workspace Captain in the sidebar (with CAPTAIN badge, not New Captain button)
    await cdp.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const cap = btns.find((b) => {
        const r = b.getBoundingClientRect();
        const t = (b.textContent || '').toLowerCase();
        return r.left < 280 && t.includes('workspace captain') && t.includes('3 workstreams');
      }) || btns.find((b) => {
        const r = b.getBoundingClientRect();
        const t = (b.textContent || '').toLowerCase();
        return r.left < 280 && t.includes('workspace captain');
      });
      if (cap) cap.click();
    })()`);
    await sleep(250);
    await clickButtonByText(cdp, "Review PR #59", { partial: true });
    await sleep(250);
    await clickButtonByText(cdp, "Fix dark mode contrast", { partial: true });
    await sleep(250);
    await clickButtonByText(cdp, "Migrate auth middleware", { partial: true });
    await sleep(350);
  }

  // Switch to Grid view (up to 4 tiles) in Advanced Mode when available (desktop)
  const switchedToGrid = width >= 1000 ? await clickButtonByText(cdp, "Grid view") : false;
  if (!switchedToGrid) {
    // On vertical/mobile, show Mission Control with NEEDS YOU alert + projects + tabs
    await clickButtonByText(cdp, "Mission Control");
  }
  await sleep(550);

  const toggleRects = await measureToggleRects(cdp, width, height);

  // 1. Real Advanced Mode — 4-Pane Tiled Grid (drastic density contrast vs Simple Mode)
  await capturePng(cdp, `${prefix}-advanced-tiled.png`);

  // Switch back to Single view for Mission Control & single-pane chat captures
  await clickButtonByText(cdp, "Single view");
  await sleep(300);

  // 2. Real Advanced Mode — Mission Control (Needs You alert + Projects + Sidebar)
  await clickButtonByText(cdp, "Mission Control");
  await sleep(450);
  await capturePng(cdp, `${prefix}-advanced-mission-control.png`);

  // 3. Real Advanced Mode — Active Chat Workspace (Permission request in Migrate auth middleware)
  const openedChat =
    (await clickButtonByText(cdp, "Migrate auth middleware", { partial: true })) ||
    (await clickButtonByText(cdp, "Review PR #59", { partial: true }));
  await sleep(500);
  if (openedChat) {
    await capturePng(cdp, `${prefix}-advanced-chat.png`);
  }

  // 3. Switch to Real Simple Mode (Active Workspace Captain)
  await clickButtonByText(cdp, "Simple");
  await sleep(650);
  const simpleToggleRects = await measureToggleRects(cdp, width, height);
  await capturePng(cdp, `${prefix}-simple-captain-active.png`);

  // Measure the real Workstreams button coordinates for live cursor click in Remotion
  const workstreamsBtnRect = await cdp.eval(`(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const wsBtn = buttons.find((b) => {
      const t = (b.textContent || '').trim();
      const title = (b.getAttribute('title') || '').toLowerCase();
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      return title.includes('workstream') || aria.includes('workstream') || /^workstreams/i.test(t) || t === '3';
    });
    if (!wsBtn) return null;
    const r = wsBtn.getBoundingClientRect();
    return {
      x: Number((r.left / ${width}).toFixed(4)),
      y: Number((r.top / ${height}).toFixed(4)),
      w: Number((r.width / ${width}).toFixed(4)),
      h: Number((r.height / ${height}).toFixed(4)),
      cx: Number(((r.left + r.width / 2) / ${width}).toFixed(4)),
      cy: Number(((r.top + r.height / 2) / ${height}).toFixed(4)),
    };
  })()`);

  // Capture live typing sequence in the real Helix composer (16 frames)
  const interactFrames = [];
  const promptText = "Run PR #59, contrast polish & Linux QA in parallel";
  await cdp.eval(`(() => {
    const ta = document.querySelector('textarea');
    if (ta) ta.focus();
  })()`);
  for (let step = 0; step < 16; step++) {
    const charCount = Math.round(((step + 1) / 16) * promptText.length);
    const slice = promptText.slice(0, charCount);
    await cdp.eval(`(() => {
      const ta = document.querySelector('textarea');
      if (!ta) return;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, ${JSON.stringify(slice)});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(45);
    const fname = `${prefix}-interact-${String(step).padStart(2, "0")}.png`;
    await capturePng(cdp, fname);
    interactFrames.push(fname);
  }

  // Clear composer before opening Workstreams drawer
  await cdp.eval(`(() => {
    const ta = document.querySelector('textarea');
    if (!ta) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, '');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(60);

  // 4. Open Real Active Workstreams Drawer (the button with badge "3" or "Workstreams")
  const openedDrawer = await cdp.eval(`(() => {
    const buttons = Array.from(document.querySelectorAll('button'));
    const wsBtn = buttons.find((b) => {
      const t = (b.textContent || '').trim();
      const title = (b.getAttribute('title') || '').toLowerCase();
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      return title.includes('workstream') || aria.includes('workstream') || /^workstreams/i.test(t) || t === '3';
    });
    if (!wsBtn) return false;
    wsBtn.click();
    return true;
  })()`);
  await sleep(550);
  if (openedDrawer) {
    await capturePng(cdp, `${prefix}-simple-captain-workstreams.png`);
  }

  // 5. Click "Save to memory" so the real Saved-to-memory confirmation state is captured
  const savedMem = await clickButtonByText(cdp, "Save to memory", { partial: true });
  await sleep(500);
  if (savedMem) {
    await capturePng(cdp, `${prefix}-simple-captain-memory.png`);
  }

  return {
    width,
    height,
    scale: 2,
    toggleRects: toggleRects.simple ? toggleRects : simpleToggleRects,
    simpleModeToggleRects: simpleToggleRects.simple ? simpleToggleRects : toggleRects,
    workstreamsBtnRect,
    interactFrames,
    captures: {
      advancedTiled: switchedToGrid
        ? `${prefix}-advanced-tiled.png`
        : `${prefix}-advanced-mission-control.png`,
      advancedMissionControl: `${prefix}-advanced-mission-control.png`,
      advancedChat: openedChat ? `${prefix}-advanced-chat.png` : `${prefix}-advanced-mission-control.png`,
      simpleCaptainActive: `${prefix}-simple-captain-active.png`,
      simpleCaptainWorkstreams: openedDrawer
        ? `${prefix}-simple-captain-workstreams.png`
        : `${prefix}-simple-captain-active.png`,
      simpleCaptainMemory: savedMem
        ? `${prefix}-simple-captain-memory.png`
        : `${prefix}-simple-captain-workstreams.png`,
    },
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const chromeBin = findChromeBinary();
  const qaPort = await getFreePort();
  const debugPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${qaPort}`;

  console.log(`[capture-real-ui] Chrome: ${chromeBin}`);
  console.log(`[capture-real-ui] Starting QA mock server on ${baseUrl}...`);
  const qaServer = await startQaServer(qaPort);
  let chrome = null;

  try {
    chrome = await launchChromeCdp(chromeBin, debugPort);
    console.log("[capture-real-ui] Capturing Landscape (1440x860 @2x) real Helix UI...");
    const landscape = await captureSuite(chrome.cdp, baseUrl, {
      width: 1440,
      height: 860,
      prefix: "landscape",
    });

    console.log("[capture-real-ui] Capturing Vertical (760x1140 @2x) real Helix UI...");
    const vertical = await captureSuite(chrome.cdp, baseUrl, {
      width: 760,
      height: 1140,
      prefix: "vertical",
    });

    const manifest = {
      generatedAt: new Date().toISOString(),
      landscape,
      vertical,
    };
    const manifestPath = path.join(OUT_DIR, "manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`[capture-real-ui] Done! Wrote manifest to ${manifestPath}`);
  } finally {
    if (chrome) {
      chrome.cdp.close();
      chrome.proc.kill();
      await sleep(300);
      try {
        fs.rmSync(chrome.userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore Windows Crashpad lock on temp profile dir
      }
    }
    qaServer.kill();
  }
}

main().catch((err) => {
  console.error("[capture-real-ui] FAILED:", err);
  process.exit(1);
});
