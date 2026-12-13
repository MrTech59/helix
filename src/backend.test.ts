import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  backendInvoke,
  extractPairingParams,
  getActiveRemoteBackend,
  getDeviceId,
  pairRemoteBackend,
  removeRemoteBackend,
} from "./backend";

describe("backend transport & device pairing", () => {
  beforeEach(() => {
    localStorage.clear();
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
});
