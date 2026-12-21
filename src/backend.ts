import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import { beginIpcTrace } from "./utils/perfMonitor";
import { rememberAndroidServerUrl } from "./androidBridge";

export interface RemoteBackend {
  id: string;
  name: string;
  url: string;
  token: string;
  os?: string;
  version?: string;
}

export interface PairedDeviceInfo {
  id: string;
  device_id: string;
  device_name: string;
  created_at: string;
  last_seen_at: string;
}

export interface PairingCodeResponse {
  code: string;
  expiresAt: string;
  pairingUrl?: string | null;
  qrSvg?: string | null;
}

export function extractPairingParams(
  search: string,
): { code: string; url?: string } | null {
  const params = new URLSearchParams(search);
  const code = params.get("pair")?.trim();
  if (!code) return null;
  const url = params.get("url")?.trim();
  return url ? { code, url } : { code };
}

const DEVICE_ID_KEY = "helix_device_id";
const BACKENDS_KEY = "helix_remote_backends";
const ACTIVE_BACKEND_KEY = "helix_active_backend";

export function isTauriEnv(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  localStorage.setItem(DEVICE_ID_KEY, generated);
  return generated;
}

export function listRemoteBackends(): RemoteBackend[] {
  try {
    const raw = localStorage.getItem(BACKENDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRemoteBackends(backends: RemoteBackend[]) {
  localStorage.setItem(BACKENDS_KEY, JSON.stringify(backends));
}

export function getActiveBackendId(): string {
  const saved = localStorage.getItem(ACTIVE_BACKEND_KEY);
  if (saved) {
    if (saved === "local" && isTauriEnv()) return "local";
    if (listRemoteBackends().some((b) => b.id === saved)) return saved;
  }
  if (isTauriEnv()) return "local";
  const remotes = listRemoteBackends();
  return remotes[0]?.id ?? "";
}

export function setActiveBackendId(id: string) {
  localStorage.setItem(ACTIVE_BACKEND_KEY, id);
  closeWs();
}

export function getActiveRemoteBackend(): RemoteBackend | null {
  const activeId = getActiveBackendId();
  if (!activeId || activeId === "local") return null;
  return listRemoteBackends().find((b) => b.id === activeId) ?? null;
}

export function isLocalBackend(): boolean {
  return isTauriEnv() && getActiveBackendId() === "local";
}

export function removeRemoteBackend(id: string) {
  const next = listRemoteBackends().filter((b) => b.id !== id);
  saveRemoteBackends(next);
  if (getActiveBackendId() === id) {
    setActiveBackendId(isTauriEnv() ? "local" : next[0]?.id ?? "");
  }
}

export function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export async function pairRemoteBackend(
  url: string,
  code: string,
  deviceName: string,
  backendName?: string,
): Promise<RemoteBackend> {
  const baseUrl = normalizeServerUrl(url);
  const deviceId = getDeviceId();
  const resp = await fetch(`${baseUrl}/api/auth/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: code.trim(),
      deviceId,
      deviceName: deviceName.trim() || "Helix Client",
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Pairing failed (${resp.status})`);
  }

  const backends = listRemoteBackends().filter((b) => b.url !== baseUrl);
  const entry: RemoteBackend = {
    id: `remote-${Date.now()}`,
    name:
      backendName?.trim() ||
      `${data.os ?? "remote"} (${new URL(baseUrl).hostname})`,
    url: baseUrl,
    token: data.token,
    os: data.os,
    version: data.version,
  };
  backends.push(entry);
  saveRemoteBackends(backends);
  setActiveBackendId(entry.id);
  rememberAndroidServerUrl(baseUrl);
  return entry;
}

export function formatVersionBadge(version?: string | null): string | null {
  const trimmed = version?.trim();
  if (!trimmed) return null;
  return /^v/i.test(trimmed) ? trimmed : `v${trimmed}`;
}

export async function refreshRemoteBackendInfo(
  backend: RemoteBackend,
): Promise<RemoteBackend | null> {
  const controller =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 4000)
    : null;
  try {
    const resp = await fetch(`${backend.url}/api/health`, {
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => null)) as {
      os?: unknown;
      version?: unknown;
    } | null;
    if (!data || typeof data !== "object") return null;

    const nextOs =
      typeof data.os === "string" && data.os.trim()
        ? data.os.trim()
        : backend.os;
    const nextVersion =
      typeof data.version === "string" && data.version.trim()
        ? data.version.trim()
        : backend.version;

    const updated: RemoteBackend = {
      ...backend,
      ...(nextOs ? { os: nextOs } : {}),
      ...(nextVersion ? { version: nextVersion } : {}),
    };

    if (updated.os !== backend.os || updated.version !== backend.version) {
      const stored = listRemoteBackends();
      const idx = stored.findIndex((b) => b.id === backend.id);
      if (idx >= 0) {
        stored[idx] = {
          ...stored[idx],
          os: updated.os,
          version: updated.version,
        };
        saveRemoteBackends(stored);
      }
    }
    return updated;
  } catch {
    return null;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export async function generateRemotePairingCode(
  backend: RemoteBackend,
): Promise<PairingCodeResponse> {
  const resp = await fetch(`${backend.url}/api/auth/pairing-code`, {
    method: "POST",
    headers: authHeaders(backend),
    body: JSON.stringify({ baseUrl: backend.url }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Failed to generate code (${resp.status})`);
  }
  return data;
}

export async function listRemoteDevices(
  backend: RemoteBackend,
): Promise<PairedDeviceInfo[]> {
  const resp = await fetch(`${backend.url}/api/devices`, {
    headers: authHeaders(backend),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Failed to list devices (${resp.status})`);
  }
  return data;
}

export async function revokeRemoteDevice(
  backend: RemoteBackend,
  id: string,
): Promise<void> {
  const resp = await fetch(`${backend.url}/api/devices/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(backend),
  });
  if (!resp.ok) {
    const data = await resp.json().catch(() => ({}));
    throw new Error(data.error || `Failed to revoke device (${resp.status})`);
  }
}

function authHeaders(backend: RemoteBackend): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${backend.token}`,
    "X-Helix-Device-Id": getDeviceId(),
  };
}

export async function backendInvoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const trace = beginIpcTrace(command, args);
  try {
    const remote = getActiveRemoteBackend();
    if (!remote) {
      const result =
        args !== undefined
          ? await tauriInvoke<T>(command, args)
          : await tauriInvoke<T>(command);
      trace.finish();
      return result;
    }

    const resp = await fetch(
      `${remote.url}/api/rpc/${encodeURIComponent(command)}`,
      {
        method: "POST",
        headers: authHeaders(remote),
        body: JSON.stringify(args ?? {}),
      },
    );

    if (resp.status === 401) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("helix-remote-auth-expired", {
            detail: { backendId: remote.id, url: remote.url },
          }),
        );
      }
      throw new Error(
        "Remote authentication failed (401). Re-pair this device.",
      );
    }

    const text = await resp.text();
    const parsed = text ? JSON.parse(text) : null;
    if (!resp.ok) {
      throw new Error(
        parsed?.error || `RPC ${command} failed (${resp.status})`,
      );
    }
    trace.finish();
    return parsed as T;
  } catch (err) {
    trace.finish(err);
    throw err;
  }
}

type EventHandler = (event: { payload: unknown }) => void;

const wsListeners = new Map<string, Set<EventHandler>>();
let wsInstance: WebSocket | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsBackendId: string | null = null;
let wsHasOpenedOnce = false;
let wsLifecycleListenersRegistered = false;

function emitSyntheticWsEvent(event: string, payload: unknown) {
  const handlers = wsListeners.get(event);
  if (!handlers) return;
  for (const h of handlers) {
    h({ payload });
  }
}

function handleResumeOrOnline() {
  if (wsListeners.size === 0) return;
  const current = getActiveRemoteBackend();
  if (!current) return;
  if (wsInstance && wsInstance.readyState === WebSocket.OPEN) {
    emitSyntheticWsEvent("ws-reconnected", { backendId: current.id });
    return;
  }
  if (!wsInstance || wsInstance.readyState === WebSocket.CLOSED) {
    ensureWsConnected(current);
  }
}

function registerWsLifecycleListeners() {
  if (wsLifecycleListenersRegistered) return;
  wsLifecycleListenersRegistered = true;
  if (typeof window !== "undefined") {
    window.addEventListener("online", handleResumeOrOnline);
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        handleResumeOrOnline();
      }
    });
  }
}

function closeWs(resetOpenedState = true) {
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  if (wsInstance) {
    wsInstance.close();
    wsInstance = null;
  }
  wsBackendId = null;
  if (resetOpenedState) {
    wsHasOpenedOnce = false;
  }
}

export function __resetWsStateForTest() {
  wsListeners.clear();
  closeWs(true);
}

function ensureWsConnected(remote: RemoteBackend) {
  registerWsLifecycleListeners();
  if (
    wsInstance &&
    wsBackendId === remote.id &&
    (wsInstance.readyState === WebSocket.OPEN ||
      wsInstance.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }
  const sameBackend = wsBackendId === remote.id;
  closeWs(!sameBackend);
  wsBackendId = remote.id;

  const wsUrl = remote.url.replace(/^http/, "ws");
  const fullUrl = `${wsUrl}/api/events?token=${encodeURIComponent(remote.token)}&deviceId=${encodeURIComponent(getDeviceId())}`;
  const ws = new WebSocket(fullUrl);
  wsInstance = ws;

  ws.onopen = () => {
    if (wsInstance !== ws) return;
    if (wsHasOpenedOnce) {
      emitSyntheticWsEvent("ws-reconnected", { backendId: remote.id });
    } else {
      emitSyntheticWsEvent("ws-connected", { backendId: remote.id });
    }
    wsHasOpenedOnce = true;
  };

  ws.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(String(msg.data));
      const handlers = wsListeners.get(parsed.event);
      if (handlers) {
        for (const h of handlers) {
          h({ payload: parsed.payload });
        }
      }
    } catch {
      // ignore malformed frames
    }
  };

  ws.onclose = () => {
    if (wsInstance === ws) {
      wsInstance = null;
      if (wsListeners.size > 0 && getActiveRemoteBackend()?.id === remote.id) {
        wsReconnectTimer = setTimeout(() => {
          const current = getActiveRemoteBackend();
          if (current) ensureWsConnected(current);
        }, 2000);
      }
    }
  };
}

export async function backendListen<T>(
  event: string,
  handler: (event: { payload: T }) => void,
): Promise<UnlistenFn> {
  const remote = getActiveRemoteBackend();
  if (!remote) {
    return tauriListen<T>(event, handler);
  }

  let set = wsListeners.get(event);
  if (!set) {
    set = new Set();
    wsListeners.set(event, set);
  }
  const wrapped = handler as EventHandler;
  set.add(wrapped);
  ensureWsConnected(remote);

  return () => {
    const currentSet = wsListeners.get(event);
    if (currentSet) {
      currentSet.delete(wrapped);
      if (currentSet.size === 0) {
        wsListeners.delete(event);
      }
    }
    if (wsListeners.size === 0) {
      closeWs();
    }
  };
}
