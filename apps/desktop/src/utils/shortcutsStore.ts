import { useEffect, useState } from "react";

export type ShortcutActionId =
  | "playPause"
  | "prevTrack"
  | "nextTrack"
  | "toggleLyrics"
  | "focusSearch";

export interface ShortcutMeta {
  id: ShortcutActionId;
  label: string;
  globalDesc: string;
  defaultCombo: string;
}

export const SHORTCUT_DEFINITIONS: ShortcutMeta[] = [
  { id: "playPause", label: "播放 / 暂停", globalDesc: "硬件 MediaPlayPause", defaultCombo: "Space" },
  { id: "prevTrack", label: "上一首", globalDesc: "硬件 MediaPreviousTrack", defaultCombo: "Alt+ArrowLeft" },
  { id: "nextTrack", label: "下一首", globalDesc: "硬件 MediaNextTrack", defaultCombo: "Alt+ArrowRight" },
  { id: "toggleLyrics", label: "打开 / 关闭桌面歌词", globalDesc: "—", defaultCombo: "Ctrl+Shift+L" },
  { id: "focusSearch", label: "聚焦搜索框", globalDesc: "—", defaultCombo: "Ctrl+K" },
];

export type ShortcutMap = Record<ShortcutActionId, string>;

const STORAGE_KEY = "bitaria.custom.shortcuts.v1";

export function defaultShortcutMap(): ShortcutMap {
  return {
    playPause: "Space",
    prevTrack: "Alt+ArrowLeft",
    nextTrack: "Alt+ArrowRight",
    toggleLyrics: "Ctrl+Shift+L",
    focusSearch: "Ctrl+K",
  };
}

export function loadShortcutMap(): ShortcutMap {
  const base = defaultShortcutMap();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    for (const def of SHORTCUT_DEFINITIONS) {
      if (typeof parsed[def.id] === "string") {
        base[def.id] = parsed[def.id] as string;
      }
    }
    return base;
  } catch {
    return base;
  }
}

const listeners = new Set<(map: ShortcutMap) => void>();

export function saveShortcutMap(next: ShortcutMap) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  for (const fn of listeners) fn(next);
}

export function useShortcutMap(): [
  ShortcutMap,
  (id: ShortcutActionId, combo: string) => void,
  () => void,
] {
  const [map, setMap] = useState<ShortcutMap>(loadShortcutMap);

  useEffect(() => {
    listeners.add(setMap);
    return () => {
      listeners.delete(setMap);
    };
  }, []);

  function updateOne(id: ShortcutActionId, combo: string) {
    const next = { ...loadShortcutMap(), [id]: combo };
    saveShortcutMap(next);
  }

  function resetAll() {
    saveShortcutMap(defaultShortcutMap());
  }

  return [map, updateOne, resetAll];
}

export function eventToShortcutCombo(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) {
    return null;
  }
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const key = e.code === "Space" ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(key);
  return parts.join("+");
}

export function formatShortcutLabel(combo: string): string {
  if (!combo) return "未绑定";
  return combo
    .replace("ArrowLeft", "←")
    .replace("ArrowRight", "→")
    .replace("ArrowUp", "↑")
    .replace("ArrowDown", "↓")
    .replace(/\+/g, " + ");
}
