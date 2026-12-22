import { useEffect } from "react";
import { bitariaApi } from "../api";
import type { PlaybackPhase, PlaybackProgressSnapshot } from "../types";
import { eventToShortcutCombo, loadShortcutMap } from "./shortcutsStore";

export function useAppShortcuts(
  phaseState: PlaybackPhase["state"],
  onProgress: (snap: PlaybackProgressSnapshot) => void,
  onLyricsState: (visible: boolean, locked: boolean) => void,
): void {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (document.body.dataset.baRecordingShortcut === "1") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;

      const combo = eventToShortcutCombo(e);
      if (!combo) return;
      const map = loadShortcutMap();

      if (map.playPause && combo === map.playPause) {
        e.preventDefault();
        if (phaseState === "playing") void bitariaApi.pausePlayback().then(onProgress).catch(() => {});
        else if (phaseState === "paused") void bitariaApi.resumePlayback().then(onProgress).catch(() => {});
      } else if (map.nextTrack && combo === map.nextTrack) {
        e.preventDefault();
        void bitariaApi.nextTrack().then(onProgress).catch(() => {});
      } else if (map.prevTrack && combo === map.prevTrack) {
        e.preventDefault();
        void bitariaApi.prevTrack().then(onProgress).catch(() => {});
      } else if (map.toggleLyrics && combo === map.toggleLyrics) {
        e.preventDefault();
        void bitariaApi
          .toggleDesktopLyrics()
          .then((st) => onLyricsState(st.visible, st.locked))
          .catch(() => {});
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [phaseState, onProgress, onLyricsState]);
}
