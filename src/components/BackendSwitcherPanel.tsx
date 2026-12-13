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

  const activeRemote = getActiveRemoteBackend();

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-auto bg-white dark:bg-neutral-900 rounded-xl shadow-xl p-6 space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Backends & Paired Devices</h2>
          <button
            onClick={onClose}
            aria-label="Close backends modal"
            className="text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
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
