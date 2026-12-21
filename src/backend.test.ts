import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetWsStateForTest,
  backendInvoke,
  backendListen,
  extractPairingParams,
  formatVersionBadge,
  getActiveRemoteBackend,
  getDeviceId,
  listRemoteBackends,
  normalizeServerUrl,
  pairRemoteBackend,
  refreshRemoteBackendInfo,
  removeRemoteBackend,
} from "./backend";

describe("backend transport & device pairing", () => {
  beforeEach(() => {
    __resetWsStateForTest();
    localStorage.clear();
    delete window.HelixAndroid;
    vi.restoreAllMocks();
  });

  it("persists a stable deviceId in localStorage", () => {
    const id1 = getDeviceId();
    const id2 = getDeviceId();
    expect(id1).toBeTruthy();
    expect(id1).toBe(id2);
  });

  it("pairs with a remote server and sends Bearer token + X-Helix-Device-Id headers", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-123",
        deviceId: getDeviceId(),
        deviceName: "Laptop",
        os: "linux",
        version: "0.1.0",
      }),
    });

    const backend = await pairRemoteBackend(
      "http://100.64.0.10:7878/",
      "ABCD-1234",
      "Laptop",
      "Linux Server",
    );

    expect(backend.url).toBe("http://100.64.0.10:7878");
    expect(backend.name).toBe("Linux Server");
    expect(getActiveRemoteBackend()?.token).toBe("tok-123");

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify([{ id: "p1", name: "Proj" }]),
    });

    const projects = await backendInvoke<Array<{ id: string }>>("list_projects");
    expect(projects).toHaveLength(1);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://100.64.0.10:7878/api/rpc/list_projects",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer tok-123",
          "X-Helix-Device-Id": getDeviceId(),
        }),
      }),
    );

    removeRemoteBackend(backend.id);
    expect(getActiveRemoteBackend()).toBeNull();
  });

  it("remembers the paired server URL through the Android bridge", async () => {
    const rememberServerUrl = vi.fn();
    window.HelixAndroid = { rememberServerUrl };
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-android",
        deviceId: getDeviceId(),
        deviceName: "Pixel",
        os: "linux",
        version: "0.1.80",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      await pairRemoteBackend(
        "http://192.168.1.50:7878/",
        "ABCD-1234",
        "Pixel",
      );
      expect(rememberServerUrl).toHaveBeenCalledWith("http://192.168.1.50:7878");
    } finally {
      delete window.HelixAndroid;
    }
  });

  it("normalizes scheme-less server URLs before pairing", async () => {
    expect(normalizeServerUrl("100.64.0.10:7878/")).toBe(
      "http://100.64.0.10:7878",
    );
    expect(
      normalizeServerUrl("http://box.tailnet.ts.net:7878/?pair=ABCD-1234"),
    ).toBe("http://box.tailnet.ts.net:7878");
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-scheme",
        os: "linux",
        version: "0.1.80",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const backend = await pairRemoteBackend(
      "100.64.0.10:7878/",
      "ABCD-1234",
      "Pixel",
    );

    expect(backend.url).toBe("http://100.64.0.10:7878");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://100.64.0.10:7878/api/auth/pair",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("rejects invalid or unsupported server URLs before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      pairRemoteBackend("ftp://host:7878", "ABCD-1234", "Pixel"),
    ).rejects.toThrow(/Unsupported server URL protocol/);
    await expect(
      pairRemoteBackend("", "ABCD-1234", "Pixel"),
    ).rejects.toThrow(/Enter the Helix server URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("explains Tailscale MagicDNS and connection failures on Android", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    window.HelixAndroid = {
      probeServer: () =>
        JSON.stringify({
          ok: false,
          reason: "unknown_host",
          message: "Host not found",
        }),
    };
    await expect(
      pairRemoteBackend(
        "http://box.tailnet.ts.net:7878",
        "ABCD-1234",
        "Pixel",
      ),
    ).rejects.toThrow(/MagicDNS/);

    window.HelixAndroid = {
      probeServer: () =>
        JSON.stringify({
          ok: false,
          reason: "connection_refused",
          message: "Connection refused",
        }),
    };
    await expect(
      pairRemoteBackend("http://box.tailnet.ts.net:7878", "ABCD-1234", "Pixel"),
    ).rejects.toThrow(/bound to 0\.0\.0\.0 or the Tailscale IP/);
  });

  it("explains TLS, loopback, and reachable-server pairing failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );

    window.HelixAndroid = {
      probeServer: () =>
        JSON.stringify({
          ok: false,
          reason: "tls_error",
          message: "TLS handshake failed",
        }),
    };
    await expect(
      pairRemoteBackend(
        "https://box.tailnet.ts.net:7878",
        "ABCD-1234",
        "Pixel",
      ),
    ).rejects.toThrow(/tailscale serve/);

    await expect(
      pairRemoteBackend("http://127.0.0.1:7878", "ABCD-1234", "Pixel"),
    ).rejects.toThrow(/refers to the phone itself/);

    window.HelixAndroid = {
      probeServer: () => JSON.stringify({ ok: true, status: 200 }),
    };
    await expect(
      pairRemoteBackend("http://box.tailnet.ts.net:7878", "ABCD-1234", "Pixel"),
    ).rejects.toThrow(/reachable \(HTTP 200\)/);
  });

  it("extracts pairing code and optional server url from query string", () => {
    expect(extractPairingParams("")).toBeNull();
    expect(extractPairingParams("?foo=bar")).toBeNull();
    expect(extractPairingParams("?pair=ABCD-1234")).toEqual({
      code: "ABCD-1234",
    });
    expect(
      extractPairingParams("?pair=WXYZ-9999&url=https%3A%2F%2Fhost.ts.net"),
    ).toEqual({
      code: "WXYZ-9999",
      url: "https://host.ts.net",
    });
  });

  it("emits ws-reconnected on WebSocket reconnect and on visibilitychange when open", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-ws",
        deviceId: getDeviceId(),
        deviceName: "Laptop",
        os: "linux",
        version: "0.1.0",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const sockets: Array<{
      readyState: number;
      onopen: (() => void) | null;
      onclose: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      close: () => void;
    }> = [];
    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 0;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor(_url: string) {
        sockets.push(this);
      }
      close() {
        this.readyState = 3;
      }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const backend = await pairRemoteBackend(
      "http://100.64.0.10:7878",
      "ABCD-1234",
      "Laptop",
    );

    const connectedHandler = vi.fn();
    const reconnectHandler = vi.fn();
    const unlistenConnected = await backendListen(
      "ws-connected",
      connectedHandler,
    );
    const unlisten = await backendListen("ws-reconnected", reconnectHandler);
    expect(sockets).toHaveLength(1);

    // Initial open fires ws-connected, and does NOT fire ws-reconnected
    sockets[0].readyState = 1;
    sockets[0].onopen?.();
    expect(connectedHandler).toHaveBeenCalledTimes(1);
    expect(reconnectHandler).not.toHaveBeenCalled();

    // Server-pushed ws-reconnected lag frame triggers reconnectHandler
    sockets[0].onmessage?.({
      data: JSON.stringify({
        event: "ws-reconnected",
        payload: { lagged: 7 },
      }),
    });
    expect(reconnectHandler).toHaveBeenCalledTimes(1);
    expect(reconnectHandler).toHaveBeenLastCalledWith({
      payload: { lagged: 7 },
    });

    // Visibility resume while open fires ws-reconnected
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(reconnectHandler).toHaveBeenCalledTimes(2);

    // Close -> scheduled reconnect -> second open fires ws-reconnected (and not ws-connected again)
    sockets[0].readyState = 3;
    sockets[0].onclose?.();
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(2);
    sockets[1].readyState = 1;
    sockets[1].onopen?.();
    expect(connectedHandler).toHaveBeenCalledTimes(1);
    expect(reconnectHandler).toHaveBeenCalledTimes(3);

    unlistenConnected();
    unlisten();
    removeRemoteBackend(backend.id);
    vi.useRealTimers();
  });

  it("delivers app-control-request events over WebSocket and sends respond_app_control over HTTP RPC", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          token: "tok-appctrl",
          os: "linux",
          version: "0.1.0",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => "null",
      });
    vi.stubGlobal("fetch", fetchMock);

    const sockets: Array<{
      readyState: number;
      onopen: (() => void) | null;
      onclose: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      close: () => void;
    }> = [];
    class MockWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 1;
      onopen: (() => void) | null = null;
      onclose: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      constructor(_url: string) {
        sockets.push(this);
      }
      close() {
        this.readyState = 3;
      }
    }
    vi.stubGlobal("WebSocket", MockWebSocket);

    const backend = await pairRemoteBackend(
      "http://100.64.0.10:7878",
      "ABCD-1234",
      "Remote Browser",
    );

    const received: unknown[] = [];
    const unlisten = await backendListen("app-control-request", (evt) => {
      received.push(evt.payload);
    });
    expect(sockets).toHaveLength(1);

    sockets[0].onmessage?.({
      data: JSON.stringify({
        event: "app-control-request",
        payload: {
          requestId: "req-ws-1",
          sessionId: "sess-1",
          action: "app_set_theme",
          params: { theme: "light" },
        },
      }),
    });

    expect(received).toEqual([
      {
        requestId: "req-ws-1",
        sessionId: "sess-1",
        action: "app_set_theme",
        params: { theme: "light" },
      },
    ]);

    await backendInvoke("respond_app_control", {
      requestId: "req-ws-1",
      ok: true,
      result: { theme: "light" },
      errorCode: null,
      errorMessage: null,
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "http://100.64.0.10:7878/api/rpc/respond_app_control",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          requestId: "req-ws-1",
          ok: true,
          result: { theme: "light" },
          errorCode: null,
          errorMessage: null,
        }),
      }),
    );

    unlisten();
    removeRemoteBackend(backend.id);
  });

  it("dispatches helix-remote-auth-expired when remote RPC returns 401", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-stale",
        deviceId: getDeviceId(),
        deviceName: "Browser",
        os: "linux",
        version: "0.1.39",
      }),
    });

    const backend = await pairRemoteBackend(
      "http://192.168.1.189:7878",
      "AAAA-BBBB",
      "Browser",
    );

    const expiredEvents: Array<{ backendId: string; url: string }> = [];
    const listener = (e: Event) => {
      expiredEvents.push(
        (e as CustomEvent<{ backendId: string; url: string }>).detail,
      );
    };
    window.addEventListener("helix-remote-auth-expired", listener);

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: "unauthorized" }),
    });

    await expect(backendInvoke("detect_installed_agents")).rejects.toThrow(
      "Remote authentication failed (401). Re-pair this device.",
    );
    expect(expiredEvents).toEqual([
      { backendId: backend.id, url: "http://192.168.1.189:7878" },
    ]);

    window.removeEventListener("helix-remote-auth-expired", listener);
    removeRemoteBackend(backend.id);
  });

  it("formats version badges and refreshes remote backend version from /api/health", async () => {
    expect(formatVersionBadge("0.2.5")).toBe("v0.2.5");
    expect(formatVersionBadge("v0.2.5")).toBe("v0.2.5");
    expect(formatVersionBadge("  ")).toBeNull();
    expect(formatVersionBadge(undefined)).toBeNull();

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        token: "tok-ver",
        deviceId: getDeviceId(),
        deviceName: "Laptop",
        os: "linux",
        version: "0.1.0",
      }),
    });

    const paired = await pairRemoteBackend(
      "http://100.64.0.20:7878",
      "CODE-1111",
      "Laptop",
      "Worker Box",
    );
    expect(paired.version).toBe("0.1.0");

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: "ok",
        os: "linux",
        arch: "x86_64",
        version: "0.2.0",
      }),
    });

    const refreshed = await refreshRemoteBackendInfo(paired);
    expect(refreshed?.version).toBe("0.2.0");
    expect(listRemoteBackends()[0]?.version).toBe("0.2.0");

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await refreshRemoteBackendInfo(paired)).toBeNull();
  });
});
