import { useEffect, useMemo, useState } from "react";
import {
  GripHorizontal,
  Languages,
  Lock,
  Minus,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { bitariaApi, subscribeCoreEvents, subscribeLyricUpdates } from "../api";
import type { LyricBundle, PlaybackProgressSnapshot } from "../types";
import {
  updateDesktopLyricSettings,
  useDesktopLyricSettings,
  type DesktopLyricSettings,
} from "../utils/lyricSettingsStore";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";

const ACCENT_HEX: Record<DesktopLyricSettings["accent"], string> = {
  amber: "#fde68a",
  sky: "#7dd3fc",
  white: "#ffffff",
  rose: "#fda4af",
  emerald: "#6ee7b7",
};

const STROKE_SHADOW: Record<DesktopLyricSettings["strokeStrength"], string> = {
  soft: "0 1px 6px rgba(0,0,0,0.72), 0 0 2px rgba(0,0,0,0.78)",
  medium:
    "0 2px 12px rgba(0,0,0,0.92), 0 0 4px rgba(0,0,0,0.96), 0 1px 2px rgba(0,0,0,0.98)",
  strong:
    "0 2px 14px rgba(0,0,0,1), 0 0 6px rgba(0,0,0,1), 1px 1px 0 rgba(0,0,0,0.98), -1px -1px 0 rgba(0,0,0,0.98)",
};

export function DesktopLyricsWindow() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot | null>(null);
  const [lyric, setLyric] = useState<LyricBundle | null>(null);
  const [hovered, setHovered] = useState<boolean>(false);
  const prefs = useDesktopLyricSettings();

  function patchPrefs(patch: Partial<DesktopLyricSettings>) {
    updateDesktopLyricSettings(patch);
  }

  useEffect(() => {
    document.documentElement.dataset.baLyricsWindow = "true";
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";

    const syncSnapshot = () => {
      void bitariaApi
        .getInitialState()
        .then((init) => setProgress(init.progress))
        .catch(() => {});
      void bitariaApi
        .getCachedLyric()
        .then((cached) => {
          if (cached !== null) setLyric(cached);
        })
        .catch(() => {});
    };
    syncSnapshot();

    let unlistenCore: (() => void) | null = null;
    let unlistenLyric: (() => void) | null = null;
    void subscribeCoreEvents((evt) => {
      if (evt.event === "progress") {
        setProgress(evt.snapshot);
      } else if (evt.event === "track_changed") {
        void bitariaApi
          .getCachedLyric()
          .then((cached) => setLyric(cached))
          .catch(() => {});
      }
    }).then((fn) => {
      unlistenCore = fn;
    });
    void subscribeLyricUpdates((next) => {
      setLyric(next);
    }).then((fn) => {
      unlistenLyric = fn;
    });

    return () => {
      if (unlistenCore !== null) unlistenCore();
      if (unlistenLyric !== null) unlistenLyric();
    };
  }, []);

  const parsed = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const posMs = progress?.position_ms ?? 0;
  const cursor = useMemo(() => findActiveLyricCursor(parsed, posMs), [parsed, posMs]);
  const activeLine = cursor.lineIndex >= 0 ? parsed.lines[cursor.lineIndex] : null;
  const isPlaying = progress?.phase.state === "playing";
  const accentHex = ACCENT_HEX[prefs.accent];
  const strokeStyle = { textShadow: STROKE_SHADOW[prefs.strokeStrength] };
  const fontFamily = prefs.fontFamily.trim().length > 0 ? prefs.fontFamily : undefined;
  const fallbackTitle =
    progress?.current_item?.source_type === "provider_track"
      ? `${progress.current_item.track.title} — ${progress.current_item.track.artists.join(" / ")}`
      : progress?.current_item?.source_type === "local_file"
        ? (progress.current_item.title ?? "本地音频")
        : "BitAria 桌面歌词";

  function cycleAccent() {
    const order: DesktopLyricSettings["accent"][] = ["amber", "sky", "white", "rose", "emerald"];
    const next = order[(order.indexOf(prefs.accent) + 1) % order.length];
    patchPrefs({ accent: next });
  }

  const iconBtnCls =
    "ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full " +
    "text-zinc-200 hover:bg-white/15 hover:text-white";

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={
        "flex h-screen w-screen select-none flex-col items-center justify-center " +
        "rounded-2xl px-6 transition-all duration-200 " +
        (hovered
          ? "bg-zinc-950/48 ring-1 ring-white/15 backdrop-blur-md"
          : "bg-transparent")
      }
    >
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button") === null) {
            void bitariaApi.windowStartDragging("desktop-lyrics");
          }
        }}
        className={
          "mb-2 flex cursor-move items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 " +
          "ring-1 ring-white/10 backdrop-blur-md transition-all duration-200 " +
          (hovered
            ? "translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-1 opacity-0")
        }
      >
        <span
          className="mr-0.5 flex h-6 w-5 items-center justify-center text-zinc-400"
          title="按住拖动"
        >
          <GripHorizontal className="h-3.5 w-3.5" />
        </span>
        <button
          type="button"
          onClick={() => void bitariaApi.prevTrack()}
          className={iconBtnCls}
          title="上一首"
        >
          <SkipBack className="h-3.5 w-3.5" fill="currentColor" />
        </button>
        <button
          type="button"
          onClick={() =>
            void (isPlaying ? bitariaApi.pausePlayback() : bitariaApi.resumePlayback())
          }
          className={
            "ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full " +
            "bg-white text-zinc-950 hover:bg-zinc-100"
          }
          title={isPlaying ? "暂停" : "播放"}
        >
          {isPlaying ? (
            <Pause className="h-3.5 w-3.5" fill="currentColor" />
          ) : (
            <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void bitariaApi.nextTrack()}
          className={iconBtnCls}
          title="下一首"
        >
          <SkipForward className="h-3.5 w-3.5" fill="currentColor" />
        </button>

        <span className="mx-1 h-3.5 w-px bg-white/15" />

        <button
          type="button"
          onClick={() => patchPrefs({ fontSize: Math.max(18, prefs.fontSize - 2) })}
          className={iconBtnCls}
          title="缩小歌词字号"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => patchPrefs({ fontSize: Math.min(44, prefs.fontSize + 2) })}
          className={iconBtnCls}
          title="放大歌词字号"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={cycleAccent}
          className={iconBtnCls}
          title="切换歌词高亮色（暖金 / 天蓝 / 纯白）"
        >
          <span
            className="h-3 w-3 rounded-full ring-1 ring-white/50"
            style={{ backgroundColor: accentHex }}
          />
        </button>
        <button
          type="button"
          onClick={() => patchPrefs({ showTranslation: !prefs.showTranslation })}
          className={`ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full ${
            prefs.showTranslation
              ? "bg-white/20 text-white"
              : "text-zinc-400 hover:bg-white/15 hover:text-white"
          }`}
          title={prefs.showTranslation ? "隐藏翻译" : "显示翻译"}
        >
          <Languages className="h-3.5 w-3.5" />
        </button>

        <span className="mx-1 h-3.5 w-px bg-white/15" />

        <button
          type="button"
          onClick={() => void bitariaApi.setDesktopLyricsLocked(true)}
          className={
            "ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full " +
            "text-amber-200 hover:bg-amber-400/20"
          }
          title="锁定鼠标穿透（可在主窗口或设置中解锁）"
        >
          <Lock className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void bitariaApi.toggleDesktopLyrics()}
          className={
            "ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full " +
            "text-zinc-300 hover:bg-rose-500/30 hover:text-rose-200"
          }
          title="关闭桌面悬浮歌词"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div
        onMouseDown={() => void bitariaApi.windowStartDragging("desktop-lyrics")}
        style={{ fontFamily }}
        className="w-full cursor-move text-center"
      >
        {activeLine !== null ? (
          <>
            <div
              style={{
                ...strokeStyle,
                fontSize: `${prefs.fontSize}px`,
                fontWeight: prefs.fontWeight,
              }}
              className="truncate leading-snug tracking-wide text-white"
            >
              {activeLine.words !== null && activeLine.words.length > 0 ? (
                activeLine.words.map((word, idx) => {
                  const passed = idx < cursor.wordIndex;
                  const activeWord = idx === cursor.wordIndex;
                  const ratio = passed ? 1 : activeWord ? cursor.wordProgress : 0;
                  const lit = ratio > 0.15;
                  return (
                    <span
                      key={idx}
                      className="inline-block whitespace-pre-wrap transition-[color,opacity,transform] duration-150"
                      style={{
                        color: lit ? accentHex : "rgba(255,255,255,0.72)",
                        transform: activeWord ? "translateY(-1px)" : "translateY(0)",
                      }}
                    >
                      {word.text}
                    </span>
                  );
                })
              ) : (
                <span style={{ color: accentHex }}>{activeLine.text}</span>
              )}
            </div>
            {prefs.showTranslation &&
              activeLine.translation !== null &&
              activeLine.translation.trim() !== "" && (
                <div
                  style={{
                    ...strokeStyle,
                    fontSize: `${Math.max(13, Math.round(prefs.fontSize * 0.52))}px`,
                  }}
                  className="mt-1 truncate font-medium text-white/90"
                >
                  {activeLine.translation}
                </div>
              )}
          </>
        ) : (
          <div
            style={{ ...strokeStyle, fontSize: `${Math.max(18, prefs.fontSize - 4)}px` }}
            className="truncate font-semibold text-white/90"
          >
            {fallbackTitle}
          </div>
        )}
      </div>
    </div>
  );
}
