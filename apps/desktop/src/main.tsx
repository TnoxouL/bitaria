import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { DesktopLyricsWindow } from "./components/DesktopLyricsWindow";

const isLyricsWindow = new URLSearchParams(window.location.search).get("window") === "lyrics";
if (isLyricsWindow) {
  document.documentElement.dataset.baLyricsWindow = "true";
}

const rootEl = document.getElementById("root");
if (rootEl !== null) {
  createRoot(rootEl).render(
    <StrictMode>
      {isLyricsWindow ? <DesktopLyricsWindow /> : <App />}
    </StrictMode>,
  );
}
