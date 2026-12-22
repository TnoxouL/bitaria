import { useEffect, useMemo, useRef } from "react";
import type { LyricBundle } from "../types";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";

interface AmllLyricsViewProps {
  lyric: LyricBundle | null;
  positionMs: number;
  showTranslation: boolean;
  showRomanization?: boolean;
  compact?: boolean;
  centered?: boolean;
  accentGlow?: string;
  onSeek: (ms: number) => void;
}

export function AmllLyricsView({
  lyric,
  positionMs,
  showTranslation,
  showRomanization = false,
  compact = false,
  centered = false,
  accentGlow = "#fcd34d",
  onSeek,
}: AmllLyricsViewProps) {
  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const cursor = useMemo(() => findActiveLyricCursor(timeline, positionMs), [timeline, positionMs]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const activeEl = activeRef.current;
    if (container === null || activeEl === null) {
      return;
    }
    const targetTop =
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
  }, [cursor.lineIndex]);

  if (timeline.lines.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        {lyric === null ? "暂无同步歌词，尽享原生声场" : "纯音乐或未收录时间轴歌词"}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="no-scrollbar lyrics-fade-mask relative h-full min-h-0 overflow-y-auto overflow-x-hidden px-3"
    >
      <div
        className={`space-y-5 ${compact ? "py-10" : "py-28"} ${
          centered ? "text-center" : "text-left"
        }`}
      >
        {timeline.lines.map((line, idx) => {
          const activeIdx = cursor.lineIndex >= 0 ? cursor.lineIndex : 0;
          const dist = Math.abs(idx - activeIdx);
          const isActive = idx === cursor.lineIndex;
          const blurPx = isActive ? 0 : Math.min(compact ? 1.2 : 2.4, dist * (compact ? 0.4 : 0.8));
          const opacity = isActive ? 1 : Math.max(0.26, 0.58 - dist * 0.11);

          return (
            <button
              key={`${line.startMs}-${idx}`}
              ref={isActive ? activeRef : null}
              type="button"
              onClick={() => onSeek(line.startMs)}
              style={{ filter: `blur(${blurPx}px)`, opacity }}
              className={
                `block w-full transition-all duration-500 ease-out ` +
                `hover:!opacity-100 hover:!blur-none ` +
                `${centered ? "origin-center text-center" : "origin-left text-left"} ` +
                `${isActive ? "translate-x-1 scale-[1.02]" : "translate-x-0 scale-100"}`
              }
            >
              <div
                className={`font-semibold leading-snug tracking-tight text-white ${
                  compact
                    ? isActive
                      ? "text-base"
                      : "text-sm"
                    : isActive
                      ? "text-2xl md:text-3xl"
                      : "text-lg md:text-xl"
                }`}
              >
                {isActive && line.words.length > 0 ? (
                  <span>
                    {line.words.map((word, wIdx) => {
                      const passed = wIdx < cursor.wordIndex;
                      const activeWord = wIdx === cursor.wordIndex;
                      const lit = passed || (activeWord && cursor.wordProgress > 0.05);
                      return (
                        <span
                          key={`${word.startMs}-${wIdx}`}
                          className="inline-block transition-all duration-150"
                          style={{
                            opacity: lit ? 1 : 0.4,
                            transform: activeWord ? "translateY(-1.5px)" : "translateY(0)",
                            textShadow: lit ? `0 0 22px ${accentGlow}55` : "none",
                          }}
                        >
                          {word.text}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  line.text
                )}
              </div>

              {showRomanization && line.romanization && (
                <div className={`mt-1 ${compact ? "text-[11px]" : "text-xs"} text-white/50`}>
                  {line.romanization}
                </div>
              )}

              {showTranslation && line.translation && (
                <div
                  className={`mt-1 font-normal ${compact ? "text-xs" : "text-sm md:text-base"} ${
                    isActive ? "text-white/75" : "text-white/45"
                  }`}
                >
                  {line.translation}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
