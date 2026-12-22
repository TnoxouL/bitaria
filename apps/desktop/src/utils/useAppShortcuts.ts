import { useEffect } from "react";
import { bitariaApi } from "../api";
import type { PlaybackPhase, PlaybackProgressSnapshot } from "../types";

export function useAppShortcuts(
  phaseState: PlaybackPhase["state"],
  onProgress: (snap: PlaybackProgressSnapshot) => void,
  onLyricsState: (visible: boolean, locked: boolean) => void,
): void {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (e.code === "Space" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (phaseState === "playing") void bitariaApi.pausePlayback().then(onProgress).catch(() => {});
        else if (phaseState === "paused") void bitariaApi.resumePlayback().then(onProgress).catch(() => {});
      } else if (e.altKey && e.code === "ArrowRight") {
        e.preventDefault();
        void bitariaApi.nextTrack().then(onProgress).catch(() => {});
      } else if (e.altKey && e.code === "ArrowLeft") {
        e.preventDefault();
        void bitariaApi.prevTrack().then(onProgress).catch(() => {});
      } else if (e.ctrlKey && e.shiftKey && e.code === "KeyL") {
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
