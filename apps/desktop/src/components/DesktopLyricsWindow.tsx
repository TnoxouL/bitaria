import { useEffect, useMemo, useState } from "react";
import { bitariaApi, subscribeCoreEvents, subscribeLyricUpdates } from "../api";
import type { LyricBundle, PlaybackProgressSnapshot } from "../types";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";

const TEXT_STROKE_STYLE = {
  textShadow:
    "0 2px 10px rgba(0,0,0,0.92), 0 0 3px rgba(0,0,0,0.95), 0 1px 2px rgba(0,0,0,0.95)",
};

export function DesktopLyricsWindow() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot | null>(null);
  const [lyric, setLyric] = useState<LyricBundle | null>(null);
  const [hovered, setHovered] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    document.body.style.overflow = "hidden";

    void bitariaApi
      .getInitialState()
      .then((init) => setProgress(init.progress))
      .catch(() => {});
    void bitariaApi
      .getCachedLyric()
      .then(setLyric)
      .catch(() => {});

    let unlistenCore: (() => void) | null = null;
    let unlistenLyric: (() => void) | null = null;
    void subscribeCoreEvents((evt) => {
      if (evt.event === "progress") {
        setProgress(evt.snapshot);
      } else if (evt.event === "track_changed") {
        void bitariaApi
          .getCachedLyric()
          .then(setLyric)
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
  const fallbackTitle =
    progress?.current_item?.source_type === "provider_track"
      ? `${progress.current_item.track.title} — ${progress.current_item.track.artists.join(" / ")}`
      : progress?.current_item?.source_type === "local_file"
        ? (progress.current_item.title ?? "本地音频")
        : "BitAria 桌面歌词";

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`flex h-screen w-screen select-none flex-col items-center justify-center rounded-2xl px-5 transition ${
        hovered ? "bg-zinc-950/55 ring-1 ring-white/15 backdrop-blur-md" : "bg-transparent"
      }`}
    >
      <div
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button") === null) {
            void bitariaApi.windowStartDragging("desktop-lyrics");
          }
        }}
        className={`mb-1.5 flex w-full cursor-move items-center justify-center gap-2 text-[11px] transition-opacity ${
          hovered ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <span className="rounded bg-black/40 px-2 py-0.5 text-zinc-400">按住拖动</span>
        <button
          type="button"
          onClick={() => void bitariaApi.prevTrack()}
          className="rounded bg-white/10 px-2 py-0.5 text-zinc-100 hover:bg-white/20"
        >
          上一首
        </button>
        <button
          type="button"
          onClick={() =>
            void (isPlaying ? bitariaApi.pausePlayback() : bitariaApi.resumePlayback())
          }
          className="rounded bg-sky-600/90 px-2.5 py-0.5 font-medium text-white hover:bg-sky-500"
        >
          {isPlaying ? "暂停" : "播放"}
        </button>
        <button
          type="button"
          onClick={() => void bitariaApi.nextTrack()}
          className="rounded bg-white/10 px-2 py-0.5 text-zinc-100 hover:bg-white/20"
        >
          下一首
        </button>
        <button
          type="button"
          title="锁定后鼠标完全穿透，可在主窗口底栏解锁"
          onClick={() => void bitariaApi.setDesktopLyricsLocked(true)}
          className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-200 hover:bg-amber-500/35"
        >
          锁定穿透
        </button>
        <button
          type="button"
          onClick={() => void bitariaApi.toggleDesktopLyrics()}
          className="rounded bg-rose-500/25 px-2 py-0.5 text-rose-200 hover:bg-rose-500/40"
        >
          关闭
        </button>
      </div>

      <div
        onMouseDown={() => void bitariaApi.windowStartDragging("desktop-lyrics")}
        className="w-full cursor-move text-center"
      >
        {activeLine !== null ? (
          <>
            <div
              style={TEXT_STROKE_STYLE}
              className="truncate text-2xl font-bold tracking-wide text-white"
            >
              {activeLine.words !== null && activeLine.words.length > 0 ? (
                activeLine.words.map((word, idx) => {
                  const isActive = idx <= cursor.wordIndex;
                  return (
                    <span
                      key={idx}
                      className={isActive ? "text-sky-300" : "text-white/85"}
                    >
                      {word.text}
                    </span>
                  );
                })
              ) : (
                <span>{activeLine.text}</span>
              )}
            </div>
            {activeLine.translation !== null && activeLine.translation.trim() !== "" && (
              <div
                style={TEXT_STROKE_STYLE}
                className="mt-1 truncate text-sm font-medium text-zinc-200"
              >
                {activeLine.translation}
              </div>
            )}
          </>
        ) : (
          <div
            style={TEXT_STROKE_STYLE}
            className="truncate text-xl font-semibold text-zinc-100"
          >
            {fallbackTitle}
          </div>
        )}
      </div>
    </div>
  );
}
