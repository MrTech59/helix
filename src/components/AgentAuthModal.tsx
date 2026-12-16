import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Send,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import type {
  AgentAuthMethodInfo,
  AgentAuthStateEvent,
  AgentConnection,
} from "../types";
import {
  cancelAgentAuth,
  listAgentAuthMethods,
  startAgentAuth,
  submitAgentAuthResponse,
} from "../api";
import { backendListen, isLocalBackend } from "../backend";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface AgentAuthModalProps {
  agent: AgentConnection;
  onClose: () => void;
  onAuthenticated?: () => void;
}

export default function AgentAuthModal({
  agent,
  onClose,
  onAuthenticated,
}: AgentAuthModalProps) {
  const [methods, setMethods] = useState<AgentAuthMethodInfo[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("");
  const [loadingMethods, setLoadingMethods] = useState(true);
  const [authState, setAuthState] = useState<AgentAuthStateEvent | null>(null);
  const [codeOrUrlInput, setCodeOrUrlInput] = useState("");
  const [terminalInput, setTerminalInput] = useState("");
  const [credentialValues, setCredentialValues] = useState<
    Record<string, string>
  >({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeFlowIdRef = useRef<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);

  const clientMode: "local" | "remote" = isLocalBackend() ? "local" : "remote";

  useEffect(() => {
    let cancelled = false;
    setLoadingMethods(true);
    listAgentAuthMethods(agent.id)
      .then((list) => {
        if (cancelled) return;
        setMethods(list);
        if (list.length > 0) {
          const preferredLocal =
            clientMode === "local"
              ? list.find((m) => m.id === "agy-google-loopback")
              : undefined;
          setSelectedMethodId(preferredLocal ? preferredLocal.id : list[0].id);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMethods(false);
      });

    return () => {
      cancelled = true;
    };
  }, [agent.id]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;

    backendListen<AgentAuthStateEvent>("agent-auth-state", (event) => {
      if (!active) return;
      const payload = event.payload;
      if (payload.agentConnectionId !== agent.id) return;
      if (
        activeFlowIdRef.current &&
        payload.flowId !== activeFlowIdRef.current
      ) {
        return;
      }
      activeFlowIdRef.current = payload.flowId;
      setAuthState(payload);
      if (payload.phase === "succeeded") {
        onAuthenticated?.();
      }
    })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // ignore listener setup error in tests
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [agent.id, onAuthenticated]);

  useEffect(() => {
    if (authState?.interaction?.type === "terminal") {
      terminalEndRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [authState]);

  const handleClose = async () => {
    if (
      activeFlowIdRef.current &&
      authState &&
      ["starting", "waiting", "verifying"].includes(authState.phase)
    ) {
      try {
        await cancelAgentAuth(activeFlowIdRef.current);
      } catch {
        // ignore cancel errors on close
      }
    }
    onClose();
  };

  const handleStart = async (methodId: string) => {
    setError(null);
    setCodeOrUrlInput("");
    setTerminalInput("");
    setCredentialValues({});
    try {
      const started = await startAgentAuth(agent.id, methodId, clientMode);
      activeFlowIdRef.current = started.flowId;
      setAuthState(started);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmitBrowserResponse = async () => {
    if (!authState || authState.interaction?.type !== "browser_url") return;
    const trimmed = codeOrUrlInput.trim();
    if (!trimmed) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const payload =
        authState.interaction.mode === "paste_code"
          ? ({ type: "code", code: trimmed } as const)
          : ({ type: "callback_url", url: trimmed } as const);
      await submitAgentAuthResponse(authState.flowId, payload);
      setCodeOrUrlInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSubmitting(false);
    }
  };

  const sendTerminalData = async (data: string) => {
    if (!authState) return;
    try {
      await submitAgentAuthResponse(authState.flowId, {
        type: "terminal_input",
        data,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSubmitTerminalLine = async () => {
    if (!authState) return;
    const toSend = `${terminalInput}\r`;
    setTerminalInput("");
    await sendTerminalData(toSend);
  };

  const handleSubmitCredentials = async () => {
    if (!authState || authState.interaction?.type !== "credentials") return;
    setIsSubmitting(true);
    setError(null);
    try {
      await submitAgentAuthResponse(authState.flowId, {
        type: "credentials",
        values: credentialValues,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFlowActive =
    authState !== null &&
    ["starting", "waiting", "verifying"].includes(authState.phase);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) void handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Sign in to ${agent.name}`}
        className="w-full max-w-xl max-h-[90dvh] flex flex-col bg-card text-card-foreground border border-border rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <KeyRound className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold leading-tight truncate">
                Sign in: {agent.name}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                {clientMode === "remote"
                  ? "Remote headless server authentication"
                  : "Local authentication"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close sign in"
            onClick={() => void handleClose()}
            className="h-8 w-8 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="p-2.5 text-xs rounded-md bg-destructive/15 text-destructive border border-destructive/30">
              {error}
            </div>
          )}

          {loadingMethods ? (
            <div className="flex items-center gap-2 py-6 justify-center text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading sign-in methods…
            </div>
          ) : !authState ? (
            <div className="space-y-3">
              {methods.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No interactive sign-in methods are available for this agent transport.
                </p>
              ) : (
                <>
                  <div className="space-y-2">
                    {methods.map((method) => {
                      const active = selectedMethodId === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          onClick={() => setSelectedMethodId(method.id)}
                          className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${
                            active
                              ? "border-primary/50 bg-primary/10"
                              : "border-border/70 bg-background/60 hover:bg-accent/50"
                          }`}
                        >
                          <div className="text-xs font-medium">{method.name}</div>
                          {method.description && (
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {method.description}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!selectedMethodId}
                      onClick={() => void handleStart(selectedMethodId)}
                    >
                      Continue
                    </Button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {authState.phase === "starting" ||
              authState.phase === "verifying" ? (
                <div className="flex items-center gap-2.5 py-4 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                  <span>{authState.message || "Working…"}</span>
                </div>
              ) : null}

              {authState.phase === "succeeded" && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium">Authentication complete</div>
                    {authState.message && (
                      <p className="mt-0.5 opacity-90">{authState.message}</p>
                    )}
                  </div>
                </div>
              )}

              {(authState.phase === "failed" ||
                authState.phase === "cancelled") && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 flex items-start gap-2.5 text-xs text-destructive">
                  <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-2 flex-1">
                    <div className="font-medium">
                      {authState.phase === "cancelled"
                        ? "Sign-in cancelled"
                        : "Sign-in failed"}
                    </div>
                    {authState.message && <p>{authState.message}</p>}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        activeFlowIdRef.current = null;
                        setAuthState(null);
                      }}
                    >
                      Try another method
                    </Button>
                  </div>
                </div>
              )}

              {authState.phase === "waiting" &&
                authState.interaction?.type === "browser_url" && (
                  <div className="space-y-3">
                    {authState.message && (
                      <p className="text-xs text-muted-foreground">
                        {authState.message}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={authState.interaction.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Sign-In Link
                      </a>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void handleCopyUrl(
                            authState.interaction?.type === "browser_url"
                              ? authState.interaction.url
                              : "",
                          )
                        }
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {copiedUrl === authState.interaction.url
                          ? "Copied"
                          : "Copy Link"}
                      </Button>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-border/60">
                      <label className="text-xs font-medium text-muted-foreground block">
                        {authState.interaction.prompt}
                      </label>
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-8 text-xs font-mono"
                          placeholder={
                            authState.interaction.mode === "paste_code"
                              ? "Paste sign-in code or callback URL…"
                              : "http://127.0.0.1:.../..."
                          }
                          value={codeOrUrlInput}
                          onChange={(e) => setCodeOrUrlInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleSubmitBrowserResponse();
                            }
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={isSubmitting || !codeOrUrlInput.trim()}
                          onClick={() => void handleSubmitBrowserResponse()}
                        >
                          Submit
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

              {authState.phase === "waiting" &&
                authState.interaction?.type === "terminal" && (
                  <div className="space-y-2.5">
                    {authState.interaction.detectedUrls.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg bg-primary/10 border border-primary/30">
                        <span className="text-[11px] font-medium text-primary mr-1">
                          Sign-in link detected:
                        </span>
                        {authState.interaction.detectedUrls.map((u) => (
                          <a
                            key={u}
                            href={u}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary text-primary-foreground text-[11px] font-medium hover:bg-primary/90"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open Link
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="rounded-lg border border-border bg-zinc-950 text-zinc-100 font-mono text-[11px] p-3 h-56 overflow-y-auto whitespace-pre-wrap break-words">
                      <div className="flex items-center gap-1.5 text-zinc-400 text-[10px] mb-1.5 pb-1 border-b border-zinc-800">
                        <Terminal className="h-3 w-3" />
                        Interactive login terminal
                      </div>
                      {authState.interaction.transcript || "Waiting for output…"}
                      <div ref={terminalEndRef} />
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void sendTerminalData("\r")}
                      >
                        Enter
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void sendTerminalData("\x1b[A")}
                      >
                        Up
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void sendTerminalData("\x1b[B")}
                      >
                        Down
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void sendTerminalData("\x03")}
                      >
                        Ctrl+C
                      </Button>
                    </div>

                    <div className="flex items-center gap-2">
                      <Input
                        className="h-8 text-xs font-mono"
                        placeholder="Type input or paste code and press Enter…"
                        value={terminalInput}
                        onChange={(e) => setTerminalInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleSubmitTerminalLine();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSubmitTerminalLine()}
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send
                      </Button>
                    </div>
                  </div>
                )}

              {authState.phase === "waiting" &&
                authState.interaction?.type === "credentials" && (
                  <div className="space-y-3">
                    {authState.message && (
                      <p className="text-xs text-muted-foreground">
                        {authState.message}
                      </p>
                    )}
                    {authState.interaction.fields.map((field) => (
                      <div key={field.key} className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">
                          {field.label}
                        </label>
                        <Input
                          type={field.secret ? "password" : "text"}
                          className="h-8 text-xs font-mono"
                          placeholder={field.placeholder ?? ""}
                          value={credentialValues[field.key] ?? ""}
                          onChange={(e) =>
                            setCredentialValues((prev) => ({
                              ...prev,
                              [field.key]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSubmitting}
                        onClick={() => void handleSubmitCredentials()}
                      >
                        {isSubmitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Save Credentials
                      </Button>
                    </div>
                  </div>
                )}
            </div>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-border bg-card/40 flex items-center justify-end gap-2 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleClose()}
          >
            {isFlowActive ? "Cancel" : "Close"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
