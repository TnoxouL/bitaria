import { useEffect, useState } from "react";
import { bitariaApi } from "../api";
import type { PlaybackSettings } from "../types";

export interface SleepTimerState {
  active: boolean;
  endsAtMs: number | null;
  action: "pause" | "quit";
  remainingSeconds: number;
}

type Listener = (state: SleepTimerState) => void;

let currentTimer: SleepTimerState = {
  active: false,
  endsAtMs: null,
  action: "pause",
  remainingSeconds: 0,
};

const listeners = new Set<Listener>();
let intervalHandle: number | null = null;

function notify() {
  for (const fn of listeners) {
    fn(currentTimer);
  }
}

export function startSleepTimer(minutes: number, action: "pause" | "quit") {
  const safeMinutes = Math.max(1, Math.min(720, Math.round(minutes)));
  const endsAtMs = Date.now() + safeMinutes * 60_000;
  currentTimer = {
    active: true,
    endsAtMs,
    action,
    remainingSeconds: safeMinutes * 60,
  };
  if (intervalHandle !== null) {
    window.clearInterval(intervalHandle);
  }
  intervalHandle = window.setInterval(() => {
    if (!currentTimer.active || currentTimer.endsAtMs === null) {
      if (intervalHandle !== null) {
        window.clearInterval(intervalHandle);
        intervalHandle = null;
      }
      return;
    }
    const leftSec = Math.max(0, Math.ceil((currentTimer.endsAtMs - Date.now()) / 1000));
    if (leftSec <= 0) {
      const actionToRun = currentTimer.action;
      cancelSleepTimer();
      void bitariaApi.pausePlayback().catch(() => {});
      if (actionToRun === "quit") {
        void bitariaApi.quitApp().catch(() => {});
      }
      return;
    }
    currentTimer = { ...currentTimer, remainingSeconds: leftSec };
    notify();
  }, 1000);
  notify();
}

export function cancelSleepTimer() {
  if (intervalHandle !== null) {
    window.clearInterval(intervalHandle);
    intervalHandle = null;
  }
  currentTimer = {
    active: false,
    endsAtMs: null,
    action: currentTimer.action,
    remainingSeconds: 0,
  };
  notify();
}

export function useSleepTimer(): SleepTimerState {
  const [state, setState] = useState<SleepTimerState>(currentTimer);
  useEffect(() => {
    listeners.add(setState);
    setState(currentTimer);
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}

export function useAppPreferences(settings: PlaybackSettings) {
  useEffect(() => {
    const root = document.documentElement;
    if (settings.reduce_motion) {
      root.dataset.baReduceMotion = "true";
    } else {
      delete root.dataset.baReduceMotion;
    }
    if (settings.ui_font_family && settings.ui_font_family.trim() !== "") {
      root.style.fontFamily = settings.ui_font_family;
    } else {
      root.style.removeProperty("font-family");
    }
  }, [settings.reduce_motion, settings.ui_font_family]);
}
