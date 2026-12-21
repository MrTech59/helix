import React from "react";
import { AlertTriangle, RotateCcw, Server } from "lucide-react";
import {
  getActiveRemoteBackend,
  isTauriEnv,
  isValidServerUrl,
  setActiveBackendId,
} from "../backend";
import BackendSwitcherPanel from "./BackendSwitcherPanel";
import { Button } from "./ui/button";

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  error: Error | null;
  showBackends: boolean;
}

export default class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      error: null,
      showBackends: false,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Helix UI error boundary caught an error:", error, info);
  }

  private handleReset = () => {
    this.setState({ error: null, showBackends: false });
  };

  private handleSwitchToLocal = () => {
    try {
      setActiveBackendId("local");
    } catch {
      // ignore storage errors
    }
    this.setState({ error: null, showBackends: false });
  };

  private handleReload = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    let activeRemote = null;
    try {
      activeRemote = getActiveRemoteBackend();
    } catch {
      activeRemote = null;
    }
    const hasInvalidActiveUrl =
      activeRemote !== null && !isValidServerUrl(activeRemote.url);
    const canSwitchToLocal = isTauriEnv() && activeRemote !== null;

    return (
      <div
        role="alert"
        className="h-dvh w-full flex flex-col items-center justify-center bg-background text-foreground p-4 sm:p-6 overflow-y-auto"
      >
        <div className="w-full max-w-lg rounded-xl border border-destructive/40 bg-card shadow-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-destructive/15 text-destructive flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-base font-semibold text-foreground">
                Something went wrong
              </h1>
              <p className="text-xs text-muted-foreground">
                Helix encountered an unexpected error while rendering the
                workspace. You can still manage your server configuration below
                or retry.
              </p>
            </div>
          </div>

          {hasInvalidActiveUrl && activeRemote && (
            <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive space-y-1">
              <div className="font-semibold">
                Invalid active server URL detected
              </div>
              <p>
                &ldquo;{activeRemote.name}&rdquo; uses{" "}
                <code className="font-mono">
                  {activeRemote.url || "(empty)"}
                </code>
                . Open Backends &amp; Paired Devices to fix or remove it.
              </p>
            </div>
          )}

          <div className="p-2.5 rounded-md bg-muted/60 border border-border text-[11px] font-mono text-muted-foreground break-words max-h-32 overflow-y-auto">
            {this.state.error.message || String(this.state.error)}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              onClick={() => this.setState({ showBackends: true })}
              className="gap-1.5"
            >
              <Server className="h-3.5 w-3.5" />
              Backends &amp; Paired Devices
            </Button>
            {canSwitchToLocal && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={this.handleSwitchToLocal}
              >
                Switch to Local
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={this.handleReset}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try Again
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={this.handleReload}
            >
              Reload
            </Button>
          </div>
        </div>

        {this.state.showBackends && (
          <BackendSwitcherPanel
            onClose={() => this.setState({ showBackends: false })}
            onBackendChanged={this.handleReset}
          />
        )}
      </div>
    );
  }
}
