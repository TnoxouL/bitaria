import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { bitariaApi } from "./api";
import { DesktopLyricsWindow } from "./components/DesktopLyricsWindow";
import { TrayMenuWindow } from "./ui/TrayMenuWindow";
import { I18nProvider } from "./i18n";

window.addEventListener("error", (event) => {
  const detail = event.error instanceof Error ? (event.error.stack ?? event.error.message) : event.message;
  void bitariaApi.logClientEvent("ERROR", "window", detail || "uncaught window error").catch(() => {});
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  const detail = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
  void bitariaApi.logClientEvent("ERROR", "window", `unhandledrejection: ${detail}`).catch(() => {});
});

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
  if (!anchor) return;
  const href = anchor.getAttribute("href")?.trim() ?? "";
  if (!(href.startsWith("https://") || href.startsWith("http://"))) return;
  event.preventDefault();
  void bitariaApi.openExternalUrl(href).catch((err) => {
    void bitariaApi.logClientEvent("ERROR", "link", `open_external_url failed: ${String(err)}`).catch(() => {});
  });
});

const windowParam = new URLSearchParams(window.location.search).get("window");
const isLyricsWindow = windowParam === "lyrics";
const isTrayMenuWindow = windowParam === "tray-menu";
if (isLyricsWindow) {
  document.documentElement.dataset.baLyricsWindow = "true";
}
if (isTrayMenuWindow) {
  document.documentElement.dataset.baTrayMenu = "true";
}

const rootEl = document.getElementById("root");
if (rootEl !== null) {
  createRoot(rootEl).render(
    <StrictMode>
      <I18nProvider>
        {isLyricsWindow ? (
          <DesktopLyricsWindow />
        ) : isTrayMenuWindow ? (
          <TrayMenuWindow />
        ) : (
          <App />
        )}
      </I18nProvider>
    </StrictMode>,
  );
}
