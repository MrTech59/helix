import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyThemeToDocument, loadAppearance } from "./themes";
import { registerPwaServiceWorker } from "./pwa";

// Apply the persisted theme synchronously before first paint (FOUC prevention).
applyThemeToDocument(loadAppearance());

registerPwaServiceWorker();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
