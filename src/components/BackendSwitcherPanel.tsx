import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  Laptop,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Server,
  Settings2,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import {
  formatVersionBadge,
  generateRemotePairingCode,
  getActiveBackendId,
  getActiveRemoteBackend,
  isTauriEnv,
  listRemoteBackends,
  listRemoteDevices,
  pairRemoteBackend,
  refreshRemoteBackendInfo,
  removeRemoteBackend,
  revokeRemoteDevice,
  setActiveBackendId,
  testRemoteBackendUrls,
  updateRemoteBackendUrls,
  type PairedDeviceInfo,
  type PairingCodeResponse,
  type RemoteBackend,
  type RemoteBackendProbeResult,
} from "../backend";
import { getAppVersion } from "../updater";
import {
  getAndroidDeviceName,
  getAndroidLastServerUrl,
  hasAndroidQrScanner,
  isAndroidApp,
  requestAndroidPairingScan,
  subscribeAndroidPairing,
} from "../androidBridge";
import {
  generateEmbeddedPairingCode,
  getEmbeddedServerStatus,
  listEmbeddedPairedDevices,
  revokeEmbeddedPairedDevice,
  setEmbeddedServerConfig,
} from "../api";
import SearchableConfigSelect from "./SearchableConfigSelect";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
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
  const [localVersion, setLocalVersion] = useState<string | null>(null);

  // Add / Pair Remote Server modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [url, setUrl] = useState(() => {
    if (isAndroidApp()) {
      return getActiveRemoteBackend()?.url || getAndroidLastServerUrl();
    }
    return isTauriEnv() ? "http://127.0.0.1:7878" : window.location.origin;
  });
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState(() =>
    isTauriEnv()
      ? "Helix Desktop"
      : getAndroidDeviceName("Mobile / Web Browser"),
  );
  const [serverName, setServerName] = useState("");
  const [fallbackUrl, setFallbackUrl] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [isPairing, setIsPairing] = useState(false);
  const [testingRemoteId, setTestingRemoteId] = useState<string | null>(null);

  // Edit server URLs modal state
  const [editingRemote, setEditingRemote] = useState<RemoteBackend | null>(null);
  const [editPrimaryUrl, setEditPrimaryUrl] = useState("");
  const [editFallbackUrl, setEditFallbackUrl] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editTesting, setEditTesting] = useState(false);
  const [editProbeResults, setEditProbeResults] = useState<
    RemoteBackendProbeResult[] | null
  >(null);

  // Main panel error
  const [error, setError] = useState<string | null>(null);

  // Active remote paired devices & pairing modal
  const [pairingInfo, setPairingInfo] = useState<PairingCodeResponse | null>(
    null,
  );
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [devices, setDevices] = useState<PairedDeviceInfo[]>([]);

  // Embedded server (Tauri desktop)
  const [embeddedStatus, setEmbeddedStatus] =
    useState<EmbeddedServerStatus | null>(null);
  const [isEmbeddedConfigOpen, setIsEmbeddedConfigOpen] = useState(false);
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

  const closeAddModal = useCallback(() => {
    setCode("");
    setServerName("");
    setFallbackUrl("");
    setModalError(null);
    setIsAddModalOpen(false);
  }, []);

  const closeEditModal = () => {
    setEditingRemote(null);
    setEditError(null);
    setEditProbeResults(null);
    setEditTesting(false);
  };

  const hasSubModal =
    isAddModalOpen ||
    isEmbeddedConfigOpen ||
    pairingInfo !== null ||
    embeddedPairing !== null ||
    editingRemote !== null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (isAddModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeAddModal();
      } else if (isEmbeddedConfigOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsEmbeddedConfigOpen(false);
      } else if (editingRemote) {
        e.preventDefault();
        e.stopPropagation();
        closeEditModal();
      } else if (pairingInfo) {
        e.preventDefault();
        e.stopPropagation();
        setPairingInfo(null);
      } else if (embeddedPairing) {
        e.preventDefault();
        e.stopPropagation();
        setEmbeddedPairing(null);
      } else {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    closeAddModal,
    editingRemote,
    embeddedPairing,
    isAddModalOpen,
    isEmbeddedConfigOpen,
    onClose,
    pairingInfo,
  ]);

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

  useEffect(() => {
    if (!isTauriEnv()) return;
    let cancelled = false;
    getAppVersion()
      .then((ver) => {
        if (!cancelled && ver) setLocalVersion(ver);
      })
      .catch(() => {
        // ignore in non-Tauri or test environments
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const current = listRemoteBackends();
    if (current.length === 0) return;
    let cancelled = false;
    Promise.all(current.map((b) => refreshRemoteBackendInfo(b)))
      .then((results) => {
        if (cancelled) return;
        const anyChanged = results.some(
          (updated, i) =>
            updated !== null &&
            (updated.version !== current[i].version ||
              updated.os !== current[i].os ||
              updated.url !== current[i].url ||
              updated.fallbackUrl !== current[i].fallbackUrl),
        );
        if (anyChanged) {
          setRemotes(listRemoteBackends());
        }
      })
      .catch(() => {
        // ignore health refresh failures
      });
    return () => {
      cancelled = true;
    };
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

  useEffect(() => {
    if (!isAddModalOpen) return;
    return subscribeAndroidPairing((result) => {
      if (result.url) setUrl(result.url);
      if (result.code) setCode(result.code);
      setModalError(null);
    });
  }, [isAddModalOpen]);

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!url.trim() || !code.trim()) {
      setModalError("Server URL and pairing code are required.");
      return;
    }
    setIsPairing(true);
    try {
      const fallback = fallbackUrl.trim();
      if (fallback) {
        await pairRemoteBackend(url, code, deviceName, serverName, fallback);
      } else {
        await pairRemoteBackend(url, code, deviceName, serverName);
      }
      closeAddModal();
      refresh();
      onBackendChanged();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsPairing(false);
    }
  };

  const handleTestRemote = async (remote: RemoteBackend) => {
    setError(null);
    setTestingRemoteId(remote.id);
    try {
      const summary = await testRemoteBackendUrls(remote);
      const selected = summary.selectedUrl;
      if (!selected) {
        const details = summary.results
          .map((r) => `${r.url}: ${r.error ?? "unreachable"}`)
          .join("; ");
        setError(
          `No reachable address for ${remote.name}${details ? ` (${details})` : ""}.`,
        );
        return;
      }
      if (selected !== remote.url) {
        const updated = updateRemoteBackendUrls(
          remote.id,
          selected,
          remote.url,
        );
        refresh();
        if (getActiveBackendId() === updated.id) {
          onBackendChanged();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingRemoteId(null);
    }
  };

  const openEditRemote = (remote: RemoteBackend) => {
    setEditingRemote(remote);
    setEditPrimaryUrl(remote.url);
    setEditFallbackUrl(remote.fallbackUrl ?? "");
    setEditError(null);
    setEditProbeResults(null);
  };

  const handleSaveEditedUrls = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRemote) return;
    setEditError(null);
    try {
      const updated = updateRemoteBackendUrls(
        editingRemote.id,
        editPrimaryUrl,
        editFallbackUrl,
      );
      closeEditModal();
      refresh();
      if (getActiveBackendId() === updated.id) {
        onBackendChanged();
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTestEditedUrls = async () => {
    setEditError(null);
    setEditTesting(true);
    setEditProbeResults(null);
    try {
      const summary = await testRemoteBackendUrls({
        url: editPrimaryUrl,
        fallbackUrl: editFallbackUrl || undefined,
      });
      setEditProbeResults(summary.results);
      if (!summary.selectedUrl) {
        setEditError("Neither address is reachable.");
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : String(err));
    } finally {
      setEditTesting(false);
    }
  };

  const handleSwapEditedUrls = () => {
    const primary = editPrimaryUrl;
    setEditPrimaryUrl(editFallbackUrl);
    setEditFallbackUrl(primary);
    setEditProbeResults(null);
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

  const handleApplyEmbeddedConfig = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setIsEmbeddedConfigOpen(false);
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

  const addServerModal = isAddModalOpen
    ? createPortal(
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pair a remote Helix server"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAddModal();
          }}
        >
          <form
            onSubmit={handlePair}
            className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-card/60">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <Server className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Pair Remote Server
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Connect to a headless Helix server using a pairing code.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close pair server modal"
                onClick={closeAddModal}
                className="h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              {modalError && (
                <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Server URL
                </label>
                <Input
                  autoFocus
                  className="font-mono text-xs"
                  placeholder="Server URL (e.g. http://100.x.y.z:7878)"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Fallback URL (optional)
                </label>
                <Input
                  className="font-mono text-xs"
                  placeholder="Fallback URL (e.g. https://helix.tailnet.ts.net)"
                  value={fallbackUrl}
                  onChange={(e) => setFallbackUrl(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Pairing code
                </label>
                <Input
                  className="font-mono text-xs uppercase"
                  placeholder="Pairing code (e.g. ABCD-1234)"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>

              {hasAndroidQrScanner() && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    if (!requestAndroidPairingScan()) {
                      setModalError("QR scanning is unavailable.");
                    }
                  }}
                >
                  <QrCode className="h-4 w-4" />
                  Scan QR Code
                </Button>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">
                    Server label
                  </label>
                  <Input
                    className="text-xs"
                    placeholder="Server label (optional)"
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-muted-foreground">
                    This device name
                  </label>
                  <Input
                    className="text-xs"
                    placeholder="This device name"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-border bg-card/40">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={closeAddModal}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPairing}>
                {isPairing ? "Pairing…" : "Pair & Connect"}
              </Button>
            </div>
          </form>
        </div>,
        document.body,
      )
    : null;

  const editRemoteModal = editingRemote
    ? createPortal(
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit server addresses"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeEditModal();
          }}
        >
          <form
            onSubmit={handleSaveEditedUrls}
            className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-card/60">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <Server className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Edit Server Addresses
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Helix automatically falls back between these URLs when one
                    is unreachable.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close edit server modal"
                onClick={closeEditModal}
                className="h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              {editError && (
                <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
                  {editError}
                </div>
              )}
              <div className="text-xs text-muted-foreground font-medium truncate">
                {editingRemote.name}
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Primary URL
                </label>
                <Input
                  autoFocus
                  className="font-mono text-xs"
                  placeholder="Primary URL"
                  value={editPrimaryUrl}
                  onChange={(e) => setEditPrimaryUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Backup URL (optional)
                </label>
                <Input
                  className="font-mono text-xs"
                  placeholder="Backup URL (optional)"
                  value={editFallbackUrl}
                  onChange={(e) => setEditFallbackUrl(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSwapEditedUrls}
                  disabled={!editFallbackUrl.trim()}
                >
                  Swap primary / backup
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleTestEditedUrls()}
                  disabled={editTesting}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${editTesting ? "animate-spin" : ""}`}
                  />
                  {editTesting ? "Testing…" : "Test connection"}
                </Button>
              </div>
              {editProbeResults && (
                <div className="space-y-1 text-[11px] rounded-md border border-border bg-card/40 p-2">
                  {editProbeResults.map((result) => (
                    <div key={result.url} className="flex items-start gap-2">
                      <span
                        className={
                          result.ok ? "text-emerald-500" : "text-destructive"
                        }
                      >
                        {result.ok ? "OK" : "FAIL"}
                      </span>
                      <span className="font-mono break-all">{result.url}</span>
                      <span className="text-muted-foreground shrink-0 ml-auto">
                        {result.ok
                          ? `${result.latencyMs ?? 0} ms`
                          : (result.error ?? "unreachable")}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-border bg-card/40">
              <Button type="button" variant="ghost" size="sm" onClick={closeEditModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Save addresses
              </Button>
            </div>
          </form>
        </div>,
        document.body,
      )
    : null;

  const embeddedConfigModal = isEmbeddedConfigOpen
    ? createPortal(
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Configure remote access server"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsEmbeddedConfigOpen(false);
          }}
        >
          <form
            onSubmit={handleApplyEmbeddedConfig}
            className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-card/60">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <Settings2 className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Configure Remote Access
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Choose the bind interface and port for this desktop&apos;s
                    embedded server.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close remote access configuration"
                onClick={() => setIsEmbeddedConfigOpen(false)}
                className="h-8 w-8 shrink-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Bind address
                </label>
                <SearchableConfigSelect
                  ariaLabel="Remote server bind address"
                  optionName="Bind address"
                  choices={[
                    { value: "0.0.0.0", name: "All interfaces / LAN (0.0.0.0)" },
                    { value: "127.0.0.1", name: "Localhost only (127.0.0.1)" },
                  ]}
                  value={embeddedHost}
                  variant="form"
                  onChange={setEmbeddedHost}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-muted-foreground">
                  Port
                </label>
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  aria-label="Remote server port"
                  value={embeddedPort}
                  onChange={(e) => setEmbeddedPort(e.target.value)}
                  className="font-mono text-xs"
                  placeholder="7878"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-border bg-card/40">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsEmbeddedConfigOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={embeddedBusy}>
                Apply bind &amp; port
              </Button>
            </div>
          </form>
        </div>,
        document.body,
      )
    : null;

  const activePairingModal =
    pairingInfo || embeddedPairing
      ? createPortal(
          <div
            className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pairing code"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setPairingInfo(null);
                setEmbeddedPairing(null);
              }
            }}
          >
            <div className="w-full max-w-md rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col">
              <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-card/60">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                    <QrCode className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground">
                      {embeddedPairing
                        ? "Pair a Browser or Phone"
                        : `Pair a Device to ${activeRemote?.name ?? "Remote Server"}`}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Scan the QR code or enter the one-time code (valid 10
                      minutes).
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close pairing code modal"
                  onClick={() => {
                    setPairingInfo(null);
                    setEmbeddedPairing(null);
                  }}
                  className="h-8 w-8 shrink-0"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                {embeddedPairing ? (
                  <>
                    <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-center">
                      <div className="text-[11px] text-muted-foreground">
                        Pairing code (10 min)
                      </div>
                      <div className="text-xl font-bold font-mono tracking-wider mt-0.5">
                        {embeddedPairing.code}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        readOnly
                        value={embeddedPairing.pairingUrl}
                        aria-label="Embedded pairing URL"
                        className="flex-1 text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          copyEmbeddedText("pair", embeddedPairing.pairingUrl)
                        }
                        className="shrink-0 gap-1"
                      >
                        {copiedEmbeddedKey === "pair" ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedEmbeddedKey === "pair" ? "Copied" : "Copy link"}
                      </Button>
                    </div>
                    {embeddedPairing.qrSvg && (
                      <div className="flex justify-center">
                        <div className="p-2.5 bg-white rounded-lg border border-border">
                          <img
                            alt="Embedded pairing QR code"
                            src={`data:image/svg+xml;utf8,${encodeURIComponent(embeddedPairing.qrSvg)}`}
                            className="w-40 h-40"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : pairingInfo ? (
                  <>
                    <div className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-center">
                      <div className="text-[11px] text-muted-foreground">
                        New pairing code (10 min)
                      </div>
                      <div className="text-xl font-bold font-mono tracking-wider mt-0.5">
                        {pairingInfo.code}
                      </div>
                    </div>
                    {pairingInfo.pairingUrl && (
                      <div className="flex items-center gap-2">
                        <Input
                          readOnly
                          value={pairingInfo.pairingUrl}
                          aria-label="Pairing URL"
                          className="flex-1 text-xs font-mono"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleCopyPairingUrl}
                          className="shrink-0 gap-1"
                        >
                          {copiedUrl ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedUrl ? "Copied" : "Copy link"}
                        </Button>
                      </div>
                    )}
                    {pairingInfo.qrSvg && (
                      <div className="flex justify-center">
                        <div className="p-2.5 bg-white rounded-lg border border-border">
                          <img
                            alt="Pairing QR code"
                            src={`data:image/svg+xml;utf8,${encodeURIComponent(pairingInfo.qrSvg)}`}
                            className="w-40 h-40"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              <div className="flex items-center justify-end px-4 sm:px-5 py-3 border-t border-border bg-card/40">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setPairingInfo(null);
                    setEmbeddedPairing(null);
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Backends & Paired Devices"
      onClick={(e) => {
        if (e.target === e.currentTarget && !hasSubModal) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92dvh] sm:max-h-[90dvh] rounded-xl border border-border bg-background shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border bg-card/60 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <Server className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-foreground truncate">
                Backends &amp; Paired Devices
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Switch between local and remote Helix servers or manage paired
                devices.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setModalError(null);
                setIsAddModalOpen(true);
              }}
              className="h-8 gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Server</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close backends modal"
              className="h-8 w-8 shrink-0"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {error && (
            <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
              {error}
            </div>
          )}

          {/* Available backends list */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Available Backends
              </h3>
              <span className="text-[11px] text-muted-foreground">
                {(isTauriEnv() ? 1 : 0) + remotes.length} configured
              </span>
            </div>

            <div className="space-y-2">
              {isTauriEnv() && (
                <div
                  className={`flex items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${
                    activeId === "local"
                      ? "border-primary/60 bg-primary/8"
                      : "border-border bg-card/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-md bg-muted flex items-center justify-center shrink-0 text-muted-foreground">
                      <Laptop className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm truncate">
                          Local (This machine)
                        </span>
                        {formatVersionBadge(localVersion) && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-4.5 font-mono font-normal"
                          >
                            {formatVersionBadge(localVersion)}
                          </Badge>
                        )}
                        {activeId === "local" && (
                          <Badge variant="default" className="text-[10px] h-4.5">
                            Active
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        Embedded Tauri SQLite &amp; local ACP processes
                      </div>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={activeId === "local" ? "secondary" : "default"}
                    onClick={() => selectBackend("local")}
                    disabled={activeId === "local"}
                    className="h-7 px-3 text-xs shrink-0"
                  >
                    {activeId === "local" ? "Active" : "Switch"}
                  </Button>
                </div>
              )}

              {remotes.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${
                    activeId === r.id
                      ? "border-primary/60 bg-primary/8"
                      : "border-border bg-card/40"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-md bg-muted flex items-center justify-center shrink-0 text-muted-foreground">
                      <Server className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm truncate">
                          {r.name}
                        </span>
                        {r.os && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-4.5 font-normal"
                          >
                            {r.os}
                          </Badge>
                        )}
                        {formatVersionBadge(r.version) && (
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-4.5 font-mono font-normal"
                            title={`Helix Server ${formatVersionBadge(r.version)}`}
                          >
                            {formatVersionBadge(r.version)}
                          </Badge>
                        )}
                        {activeId === r.id && (
                          <Badge variant="default" className="text-[10px] h-4.5">
                            Active
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono truncate">
                        {r.url}
                      </div>
                      {r.fallbackUrl && (
                        <div
                          className="text-[11px] text-muted-foreground/80 font-mono truncate"
                          title={`Backup URL: ${r.fallbackUrl}`}
                        >
                          Backup: {r.fallbackUrl}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {r.fallbackUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Use backup URL for ${r.name}`}
                        title="Switch to backup URL"
                        onClick={() => {
                          try {
                            const updated = updateRemoteBackendUrls(
                              r.id,
                              r.fallbackUrl!,
                              r.url,
                            );
                            refresh();
                            if (getActiveBackendId() === updated.id) {
                              onBackendChanged();
                            }
                          } catch (err) {
                            setError(err instanceof Error ? err.message : String(err));
                          }
                        }}
                        className="h-7 px-2 text-[11px]"
                      >
                        Use backup
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Test connection for ${r.name}`}
                      title={`Test connection for ${r.name}`}
                      disabled={testingRemoteId === r.id}
                      onClick={() => void handleTestRemote(r)}
                      className="h-7 w-7 text-muted-foreground"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${testingRemoteId === r.id ? "animate-spin" : ""}`}
                      />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit addresses for ${r.name}`}
                      title={`Edit addresses for ${r.name}`}
                      onClick={() => openEditRemote(r)}
                      className="h-7 w-7 text-muted-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={activeId === r.id ? "secondary" : "default"}
                      onClick={() => selectBackend(r.id)}
                      disabled={activeId === r.id}
                      className="h-7 px-3 text-xs"
                    >
                      {activeId === r.id ? "Active" : "Switch"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${r.name}`}
                      title={`Remove ${r.name}`}
                      onClick={() => {
                        removeRemoteBackend(r.id);
                        refresh();
                        onBackendChanged();
                      }}
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}

              {!isTauriEnv() && remotes.length === 0 && (
                <div className="p-6 rounded-lg border border-dashed border-border text-center space-y-2">
                  <p className="text-xs text-muted-foreground">
                    No remote Helix servers paired yet.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setModalError(null);
                      setIsAddModalOpen(true);
                    }}
                    className="gap-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Pair Remote Server
                  </Button>
                </div>
              )}
            </div>
          </section>

          {/* Embedded Remote Access (Tauri desktop) */}
          {isTauriEnv() && (
            <section className="space-y-3 border-t border-border pt-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Remote Access (This Machine)
                    </h3>
                    <span
                      className={`px-2 py-0.5 text-[10px] rounded-full font-medium ${
                        embeddedStatus?.running
                          ? "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {embeddedStatus?.running ? "Running" : "Stopped"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Serve the Helix web UI &amp; API directly from this desktop
                    app for browser or mobile access.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Configure remote access"
                    onClick={() => setIsEmbeddedConfigOpen(true)}
                    className="h-7 px-2.5 text-xs gap-1"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Configure</span>
                  </Button>
                  <button
                    type="button"
                    role="switch"
                    aria-label="Enable remote access server"
                    aria-checked={Boolean(embeddedStatus?.enabled)}
                    disabled={embeddedBusy}
                    onClick={handleToggleEmbeddedServer}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                      embeddedStatus?.enabled
                        ? "bg-primary border-primary"
                        : "bg-muted border-border"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        embeddedStatus?.enabled
                          ? "translate-x-4"
                          : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {embeddedStatus?.error && (
                <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
                  {embeddedStatus.error}
                </div>
              )}

              {embeddedStatus?.running && (
                <div className="p-3 rounded-lg border border-border bg-card/50 space-y-3">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground shrink-0">
                        Local URL:
                      </span>
                      <span className="font-mono truncate flex-1">
                        {embeddedStatus.localUrl}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          copyEmbeddedText("local", embeddedStatus.localUrl)
                        }
                        className="h-6 px-2 text-xs gap-1 shrink-0"
                      >
                        {copiedEmbeddedKey === "local" ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedEmbeddedKey === "local" ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    {embeddedStatus.lanUrl && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground shrink-0">
                          LAN URL:
                        </span>
                        <span className="font-mono truncate flex-1">
                          {embeddedStatus.lanUrl}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            copyEmbeddedText("lan", embeddedStatus.lanUrl!)
                          }
                          className="h-6 px-2 text-xs gap-1 shrink-0"
                        >
                          {copiedEmbeddedKey === "lan" ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedEmbeddedKey === "lan" ? "Copied" : "Copy"}
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-border/60">
                    <span className="text-xs text-muted-foreground">
                      Paired devices ({embeddedDevices.length})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleGenerateEmbeddedPairing}
                      className="h-7 px-2.5 text-xs gap-1.5"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Generate pairing code
                    </Button>
                  </div>

                  {embeddedDevices.length > 0 && (
                    <div className="space-y-1.5">
                      {embeddedDevices.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between text-xs px-2.5 py-2 rounded-md border border-border bg-background/70"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Smartphone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <span className="font-medium truncate">
                              {d.device_name}
                            </span>
                            <span className="text-muted-foreground font-mono text-[11px]">
                              ({d.device_id.slice(0, 8)}…)
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRevokeEmbeddedDevice(d.id)}
                            className="h-6 px-2 text-xs text-destructive hover:text-destructive"
                          >
                            Revoke
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Devices paired to active remote backend */}
          {activeRemote && (
            <section className="space-y-2.5 border-t border-border pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">
                  Devices Paired to {activeRemote.name}
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleGenerateCode}
                  className="h-7 px-2.5 text-xs gap-1.5 shrink-0"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Generate pairing code
                </Button>
              </div>

              {devices.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">
                  No other paired devices listed for this server.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {devices.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded-lg border border-border bg-card/40"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Smartphone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="font-medium truncate">
                          {d.device_name}
                        </span>
                        <span className="text-muted-foreground font-mono text-[11px]">
                          ({d.device_id.slice(0, 8)}…)
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevokeDevice(d.id)}
                        className="h-6 px-2 text-xs text-destructive hover:text-destructive"
                      >
                        Revoke
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
        {addServerModal}
        {editRemoteModal}
        {embeddedConfigModal}
      {activePairingModal}
    </div>
  );
}
