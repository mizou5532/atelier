import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { appliquerTheme, suivreSysteme } from "./theme";
import { chargerPreferences } from "./preferences";

appliquerTheme();
suivreSysteme();
chargerPreferences();

// Service worker : seulement pour recevoir les notifications de resets (aucune mise en cache).
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);

createRoot(document.getElementById("racine")!).render(<StrictMode><App /></StrictMode>);
