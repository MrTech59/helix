import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import DetachedSessionWindow from "./components/DetachedSessionWindow";
import "./index.css";
import { applyThemeToDocument, loadAppearance } from "./themes";
import { registerPwaServiceWorker } from "./pwa";
import { startPerfMonitor } from "./utils/perfMonitor";

// Apply the persisted theme synchronously before first paint (FOUC prevention).
applyThemeToDocument(loadAppearance());

startPerfMonitor();
registerPwaServiceWorker();

const detachedSessionId =
  typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("detachedSession")?.trim()
    : null;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {detachedSessionId ? (
      <DetachedSessionWindow sessionId={detachedSessionId} />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
