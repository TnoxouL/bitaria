import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { DesktopLyricsWindow } from "./components/DesktopLyricsWindow";
import { I18nProvider } from "./i18n";

const isLyricsWindow = new URLSearchParams(window.location.search).get("window") === "lyrics";
if (isLyricsWindow) {
  document.documentElement.dataset.baLyricsWindow = "true";
}

const rootEl = document.getElementById("root");
if (rootEl !== null) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>{isLyricsWindow ? <DesktopLyricsWindow /> : <App />}</I18nProvider>
    </StrictMode>,
  );
}
