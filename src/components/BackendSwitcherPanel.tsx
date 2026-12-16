import { useEffect, useState } from "react";
import {
  generateRemotePairingCode,
  getActiveBackendId,
  getActiveRemoteBackend,
  isTauriEnv,
  listRemoteBackends,
  listRemoteDevices,
  pairRemoteBackend,
  removeRemoteBackend,
  revokeRemoteDevice,
  setActiveBackendId,
  type PairedDeviceInfo,
  type PairingCodeResponse,
  type RemoteBackend,
} from "../backend";
import {
  generateEmbeddedPairingCode,
  getEmbeddedServerStatus,
  listEmbeddedPairedDevices,
  revokeEmbeddedPairedDevice,
  setEmbeddedServerConfig,
} from "../api";
import SearchableConfigSelect from "./SearchableConfigSelect";
import type {
  EmbeddedPairingCodeInfo,
  EmbeddedServerStatus,
} from "../types";

interface BackendSwitcherPanelProps {
  onClose: () => void;
  onBackendChanged: () => void;
}

export default function BackendSwitcherPanel({
  onClose,
  onBackendChanged,
}: BackendSwitcherPanelProps) {
  const [remotes, setRemotes] = useState<RemoteBackend[]>(() =>
    listRemoteBackends(),
  );
  const [activeId, setActiveId] = useState<string>(() => getActiveBackendId());
  const [url, setUrl] = useState(() =>
    isTauriEnv() ? "http://127.0.0.1:7878" : window.location.origin,
  );
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState(() =>
    isTauriEnv() ? "Helix Desktop" : "Mobile / Web Browser",
  );
  const [serverName, setServerName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPairing, setIsPairing] = useState(false);

  const [pairingInfo, setPairingInfo] = useState<PairingCodeResponse | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [devices, setDevices] = useState<PairedDeviceInfo[]>([]);

  const [embeddedStatus, setEmbeddedStatus] =
    useState<EmbeddedServerStatus | null>(null);
  const [embeddedHost, setEmbeddedHost] = useState("0.0.0.0");
  const [embeddedPort, setEmbeddedPort] = useState("7878");
  const [embeddedBusy, setEmbeddedBusy] = useState(false);
  const [embeddedPairing, setEmbeddedPairing] =
    useState<EmbeddedPairingCodeInfo | null>(null);
  const [embeddedDevices, setEmbeddedDevices] = useState<PairedDeviceInfo[]>(
    [],
  );
  const [copiedEmbeddedKey, setCopiedEmbeddedKey] = useState<string | null>(
    null,
  );

  const activeRemote = getActiveRemoteBackend();

  const refreshEmbeddedServer = async () => {
    if (!isTauriEnv()) return;
    try {
      const st = await getEmbeddedServerStatus();
      setEmbeddedStatus(st);
      setEmbeddedHost(st.host);
      setEmbeddedPort(String(st.port));
      if (st.running) {
        const devs = await listEmbeddedPairedDevices();
        setEmbeddedDevices(devs);
      } else {
        setEmbeddedDevices([]);
      }
    } catch {
      // ignore in non-Tauri or unmocked test environments
    }
  };

  useEffect(() => {
    void refreshEmbeddedServer();
  }, []);

  const refresh = () => {
    setRemotes(listRemoteBackends());
    setActiveId(getActiveBackendId());
  };

  useEffect(() => {
    if (!activeRemote) {
      setDevices([]);
      return;
    }
    listRemoteDevices(activeRemote)
      .then(setDevices)
      .catch(() => setDevices([]));
  }, [activeId]);

  const selectBackend = (id: string) => {
    setActiveBackendId(id);
    setActiveId(id);
    setPairingInfo(null);
    setCopiedUrl(false);
    onBackendChanged();
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!url.trim() || !code.trim()) {
      setError("Server URL and pairing code are required.");
      return;
    }
    setIsPairing(true);
    try {
      await pairRemoteBackend(url, code, deviceName, serverName);
      setCode("");
      setServerName("");
      refresh();
      onBackendChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setIsPairing(false);
    }
  };

  const handleGenerateCode = async () => {
    if (!activeRemote) return;
    setError(null);
    setCopiedUrl(false);
    try {
      const info = await generateRemotePairingCode(activeRemote);
      setPairingInfo(info);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCopyPairingUrl = async () => {
    if (!pairingInfo?.pairingUrl) return;
    try {
      await navigator.clipboard.writeText(pairingInfo.pairingUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRevokeDevice = async (id: string) => {
    if (!activeRemote) return;
    try {
      await revokeRemoteDevice(activeRemote, id);
      setDevices((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(String(err));
    }
  };

  const handleToggleEmbeddedServer = async () => {
    if (!isTauriEnv() || embeddedBusy) return;
    setError(null);
    setEmbeddedBusy(true);
    const nextEnabled = !(embeddedStatus?.enabled ?? false);
    const parsedPort = Number.parseInt(embeddedPort, 10);
    const portNum =
      Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? parsedPort
        : 7878;
    try {
      const st = await setEmbeddedServerConfig(
        nextEnabled,
        embeddedHost,
        portNum,
      );
      setEmbeddedStatus(st);
      setEmbeddedHost(st.host);
      setEmbeddedPort(String(st.port));
      if (!st.running) {
        setEmbeddedPairing(null);
        setEmbeddedDevices([]);
      } else {
        const devs = await listEmbeddedPairedDevices().catch(() => []);
        setEmbeddedDevices(devs);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setEmbeddedBusy(false);
    }
  };

  const handleApplyEmbeddedConfig = async () => {
    if (!isTauriEnv() || embeddedBusy) return;
    setError(null);
    setEmbeddedBusy(true);
    const parsedPort = Number.parseInt(embeddedPort, 10);
    const portNum =
      Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? parsedPort
        : 7878;
    try {
      const st = await setEmbeddedServerConfig(
        embeddedStatus?.enabled ?? false,
        embeddedHost,
        portNum,
      );
      setEmbeddedStatus(st);
      setEmbeddedHost(st.host);
      setEmbeddedPort(String(st.port));
    } catch (err) {
      setError(String(err));
    } finally {
      setEmbeddedBusy(false);
    }
  };

  const handleGenerateEmbeddedPairing = async () => {
    setError(null);
    try {
      const info = await generateEmbeddedPairingCode();
      setEmbeddedPairing(info);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRevokeEmbeddedDevice = async (id: string) => {
    try {
      await revokeEmbeddedPairedDevice(id);
      setEmbeddedDevices((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(String(err));
    }
  };

  const copyEmbeddedText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEmbeddedKey(key);
      setTimeout(() => setCopiedEmbeddedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Backends & Paired Devices"
    >
      <div className="w-full max-w-2xl max-h-[92dvh] sm:max-h-[90dvh] overflow-auto bg-white dark:bg-neutral-900 rounded-xl shadow-xl p-4 sm:p-6 space-y-5 sm:space-y-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-bold truncate">Backends & Paired Devices</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backends modal"
            className="h-9 w-9 sm:h-7 sm:w-7 inline-flex items-center justify-center rounded-md text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="p-2.5 text-sm rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Available backends</h3>
          {isTauriEnv() && (
            <div
              className={`flex items-center justify-between p-3 rounded border ${
                activeId === "local"
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
                  : "border-neutral-200 dark:border-neutral-800"
              }`}
            >
              <div>
                <div className="font-medium text-sm">Local (This machine)</div>
                <div className="text-xs text-neutral-500">
                  Embedded Tauri SQLite & local ACP processes
                </div>
              </div>
              <button
                onClick={() => selectBackend("local")}
                disabled={activeId === "local"}
                className="px-3 py-1 text-xs rounded bg-blue-600 text-white disabled:opacity-50"
              >
                {activeId === "local" ? "Active" : "Switch"}
              </button>
            </div>
          )}

          {remotes.map((r) => (
            <div
              key={r.id}
              className={`flex items-center justify-between p-3 rounded border ${
                activeId === r.id
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
                  : "border-neutral-200 dark:border-neutral-800"
              }`}
            >
              <div className="min-w-0 mr-2">
                <div className="font-medium text-sm truncate">
                  {r.name}{" "}
                  {r.os && (
                    <span className="text-xs font-normal text-neutral-500">
                      ({r.os})
                    </span>
                  )}
                </div>
                <div className="text-xs text-neutral-500 font-mono truncate">
                  {r.url}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => selectBackend(r.id)}
                  disabled={activeId === r.id}
                  className="px-3 py-1 text-xs rounded bg-blue-600 text-white disabled:opacity-50"
                >
                  {activeId === r.id ? "Active" : "Switch"}
                </button>
                <button
                  onClick={() => {
                    removeRemoteBackend(r.id);
                    refresh();
                    onBackendChanged();
                  }}
                  className="px-2 py-1 text-xs text-red-600 hover:underline"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        {isTauriEnv() && (
          <div className="space-y-3 border-t border-neutral-200 dark:border-neutral-800 pt-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold">
                    Remote Access (This Machine)
                  </h3>
                  <span
                    className={`px-2 py-0.5 text-[11px] rounded-full font-medium ${
                      embeddedStatus?.running
                        ? "bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300"
                        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                    }`}
                  >
                    {embeddedStatus?.running ? "Running" : "Stopped"}
                  </span>
                </div>
                <p className="text-xs text-neutral-500">
                  Serve the Helix web UI & API directly from this desktop app for
                  browser or mobile access.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Enable remote access server"
                aria-checked={Boolean(embeddedStatus?.enabled)}
                disabled={embeddedBusy}
                onClick={handleToggleEmbeddedServer}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                  embeddedStatus?.enabled
                    ? "bg-blue-600 border-blue-600"
                    : "bg-neutral-200 dark:bg-neutral-700 border-neutral-300 dark:border-neutral-600"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    embeddedStatus?.enabled ? "translate-x-4" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {embeddedStatus?.error && (
              <div className="p-2 text-xs rounded bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200">
                {embeddedStatus.error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
              <SearchableConfigSelect
                ariaLabel="Remote server bind address"
                optionName="Bind address"
                choices={[
                  { value: "0.0.0.0", name: "All interfaces / LAN (0.0.0.0)" },
                  { value: "127.0.0.1", name: "Localhost only (127.0.0.1)" },
                ]}
                value={embeddedHost}
                variant="compact"
                triggerClassName="h-8 px-2.5 text-xs"
                onChange={setEmbeddedHost}
              />
              <input
                type="number"
                min={1}
                max={65535}
                aria-label="Remote server port"
                value={embeddedPort}
                onChange={(e) => setEmbeddedPort(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                placeholder="7878"
              />
              <button
                type="button"
                disabled={embeddedBusy}
                onClick={handleApplyEmbeddedConfig}
                className="px-3 py-1.5 text-xs rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
              >
                Apply bind & port
              </button>
            </div>

            {embeddedStatus?.running && (
              <div className="p-3 rounded bg-neutral-100 dark:bg-neutral-800/70 space-y-2.5">
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-500 shrink-0">Local URL:</span>
                    <span className="font-mono truncate flex-1">
                      {embeddedStatus.localUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyEmbeddedText("local", embeddedStatus.localUrl)
                      }
                      className="px-2 py-0.5 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 shrink-0"
                    >
                      {copiedEmbeddedKey === "local" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  {embeddedStatus.lanUrl && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 shrink-0">LAN URL:</span>
                      <span className="font-mono truncate flex-1">
                        {embeddedStatus.lanUrl}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          copyEmbeddedText("lan", embeddedStatus.lanUrl!)
                        }
                        className="px-2 py-0.5 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 shrink-0"
                      >
                        {copiedEmbeddedKey === "lan" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-medium">
                    Pair a browser or phone
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateEmbeddedPairing}
                    className="px-3 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700"
                  >
                    Generate pairing code
                  </button>
                </div>

                {embeddedPairing && (
                  <div className="p-2.5 rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 space-y-2">
                    <div className="text-xs font-mono">
                      Pairing code (10 min):{" "}
                      <strong>{embeddedPairing.code}</strong>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={embeddedPairing.pairingUrl}
                        aria-label="Embedded pairing URL"
                        className="flex-1 px-2 py-1 text-xs font-mono rounded border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          copyEmbeddedText("pair", embeddedPairing.pairingUrl)
                        }
                        className="px-2.5 py-1 text-xs rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 shrink-0"
                      >
                        {copiedEmbeddedKey === "pair" ? "Copied" : "Copy link"}
                      </button>
                    </div>
                    {embeddedPairing.qrSvg && (
                      <div className="flex justify-center p-2 bg-white rounded border border-neutral-200 w-fit">
                        <img
                          alt="Embedded pairing QR code"
                          src={`data:image/svg+xml;utf8,${encodeURIComponent(embeddedPairing.qrSvg)}`}
                          className="w-36 h-36"
                        />
                      </div>
                    )}
                  </div>
                )}

                {embeddedDevices.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] font-medium text-neutral-500">
                      Paired devices
                    </div>
                    {embeddedDevices.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between text-xs p-1.5 rounded border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                      >
                        <div>
                          <span className="font-medium">{d.device_name}</span>{" "}
                          <span className="text-neutral-500 font-mono">
                            ({d.device_id.slice(0, 8)}…)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRevokeEmbeddedDevice(d.id)}
                          className="text-red-600 hover:underline"
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handlePair} className="space-y-3 border-t border-neutral-200 dark:border-neutral-800 pt-4">
          <h3 className="text-sm font-semibold">Pair a remote Helix server</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              className="px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono"
              placeholder="Server URL (e.g. http://100.x.y.z:7878)"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              className="px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono uppercase"
              placeholder="Pairing code (e.g. ABCD-1234)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <input
              className="px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder="Server label (optional)"
              value={serverName}
              onChange={(e) => setServerName(e.target.value)}
            />
            <input
              className="px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder="This device name"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
            />
          </div>
          <button
            type="submit"
            disabled={isPairing}
            className="px-4 py-2 text-sm rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
          >
            {isPairing ? "Pairing…" : "Pair & Connect"}
          </button>
        </form>

        {activeRemote && (
          <div className="space-y-3 border-t border-neutral-200 dark:border-neutral-800 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Devices paired to {activeRemote.name}
              </h3>
              <button
                type="button"
                onClick={handleGenerateCode}
                className="px-3 py-1 text-xs rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Generate pairing code
              </button>
            </div>
            {pairingInfo && (
              <div className="p-3 rounded bg-neutral-100 dark:bg-neutral-800 space-y-3">
                <div className="text-sm font-mono">
                  New pairing code (10 min): <strong>{pairingInfo.code}</strong>
                </div>
                {pairingInfo.pairingUrl && (
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={pairingInfo.pairingUrl}
                      aria-label="Pairing URL"
                      className="flex-1 px-2 py-1 text-xs font-mono rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                    />
                    <button
                      type="button"
                      onClick={handleCopyPairingUrl}
                      className="px-2.5 py-1 text-xs rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 shrink-0"
                    >
                      {copiedUrl ? "Copied" : "Copy link"}
                    </button>
                  </div>
                )}
                {pairingInfo.qrSvg && (
                  <div className="flex justify-center p-2 bg-white rounded border border-neutral-200 w-fit">
                    <img
                      alt="Pairing QR code"
                      src={`data:image/svg+xml;utf8,${encodeURIComponent(pairingInfo.qrSvg)}`}
                      className="w-40 h-40"
                    />
                  </div>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              {devices.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between text-xs p-2 rounded border border-neutral-200 dark:border-neutral-800"
                >
                  <div>
                    <span className="font-medium">{d.device_name}</span>{" "}
                    <span className="text-neutral-500 font-mono">
                      ({d.device_id.slice(0, 8)}…)
                    </span>
                  </div>
                  <button
                    onClick={() => handleRevokeDevice(d.id)}
                    className="text-red-600 hover:underline"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
