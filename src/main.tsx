import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyThemeToDocument, loadAppearance } from "./themes";
import { registerPwaServiceWorker } from "./pwa";
import { startPerfMonitor } from "./utils/perfMonitor";

// Apply the persisted theme synchronously before first paint (FOUC prevention).
applyThemeToDocument(loadAppearance());

startPerfMonitor();
registerPwaServiceWorker();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
