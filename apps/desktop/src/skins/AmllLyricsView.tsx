import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import type { LyricBundle } from "../types";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";

interface AmllLyricsViewProps {
  lyric: LyricBundle | null;
  positionMs: number;
  showTranslation: boolean;
  showRomanization?: boolean;
  copyMode?: boolean;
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
  copyMode = false,
  compact = false,
  centered = false,
  accentGlow = "#fcd34d",
  onSeek,
}: AmllLyricsViewProps) {
  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const cursor = useMemo(() => findActiveLyricCursor(timeline, positionMs), [timeline, positionMs]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLElement | null>(null);
  const prevLangKeyRef = useRef(`${showTranslation}:${showRomanization}`);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (copyMode) return;
    const container = containerRef.current;
    const activeEl = activeRef.current;
    if (container === null || activeEl === null) return;

    const langKey = `${showTranslation}:${showRomanization}`;
    const langChanged = prevLangKeyRef.current !== langKey;
    prevLangKeyRef.current = langKey;

    const scrollToActive = () => {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: langChanged ? "instant" : "smooth",
      });
    };

    if (langChanged) {
      window.requestAnimationFrame(scrollToActive);
    } else {
      scrollToActive();
    }
  }, [cursor.lineIndex, showTranslation, showRomanization, copyMode]);

  function copyText(text: string, id: string) {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
      })
      .catch(() => {});
  }

  function handleCopyAll() {
    const full = timeline.lines
      .map((line) => {
        const parts = [line.text];
        if (showTranslation && line.translation) parts.push(line.translation);
        return parts.join("\n");
      })
      .join("\n\n");
    copyText(full, "__all__");
  }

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
      className={
        `no-scrollbar relative h-full min-h-0 overflow-y-auto overflow-x-hidden px-3 ` +
        `${copyMode ? "select-text" : "lyrics-fade-mask"}`
      }
    >
      {copyMode && (
        <div
          className={
            "sticky top-2 z-20 mb-4 flex items-center justify-between rounded-xl " +
            "bg-zinc-900/90 px-3.5 py-2 text-xs text-zinc-200 ring-1 ring-white/12 backdrop-blur-md"
          }
        >
          <span>歌词复制模式：可自由划选任意文本，或点击右侧按钮复制单句 / 全篇</span>
          <button
            type="button"
            onClick={handleCopyAll}
            className={
              "ba-btn flex items-center gap-1 rounded-full bg-white px-3 py-1 " +
              "text-[11px] font-semibold text-zinc-950"
            }
          >
            {copiedId === "__all__" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copiedId === "__all__" ? "已复制全部" : "复制全部"}</span>
          </button>
        </div>
      )}

      <div
        className={`space-y-5 ${compact ? "py-10" : copyMode ? "py-4" : "py-28"} ${
          centered ? "text-center" : "text-left"
        }`}
      >
        {timeline.lines.map((line, idx) => {
          const activeIdx = cursor.lineIndex >= 0 ? cursor.lineIndex : 0;
          const dist = Math.abs(idx - activeIdx);
          const isActive = idx === cursor.lineIndex;
          const lineKey = `${line.startMs}-${idx}`;

          if (copyMode) {
            const copyPayload =
              showTranslation && line.translation ? `${line.text}\n${line.translation}` : line.text;
            return (
              <div
                key={lineKey}
                ref={(el) => {
                  if (isActive) activeRef.current = el;
                }}
                className={
                  "group flex items-start justify-between gap-3 rounded-xl px-3 py-2 " +
                  "transition hover:bg-white/[0.06]"
                }
              >
                <div className="min-w-0 flex-1 select-text">
                  <div className={`text-base font-medium ${isActive ? "text-amber-200" : "text-zinc-100"}`}>
                    {line.text}
                  </div>
                  {showTranslation && line.translation && (
                    <div className="mt-0.5 text-sm text-zinc-400">{line.translation}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(copyPayload, lineKey)}
                  className={
                    "ba-btn shrink-0 rounded-full bg-white/[0.08] px-2.5 py-1 text-[11px] " +
                    "text-zinc-300 opacity-70 hover:bg-white/[0.16] group-hover:opacity-100"
                  }
                >
                  {copiedId === lineKey ? "已复制" : "复制"}
                </button>
              </div>
            );
          }

          const blurPx = isActive ? 0 : Math.min(compact ? 1.2 : 2.4, dist * (compact ? 0.4 : 0.8));
          const opacity = isActive ? 1 : Math.max(0.26, 0.58 - dist * 0.11);

          return (
            <button
              key={lineKey}
              ref={(el) => {
                if (isActive) activeRef.current = el;
              }}
              type="button"
              onClick={() => onSeek(line.startMs)}
              style={{ filter: `blur(${blurPx}px)`, opacity }}
              className={
                `block w-full transition-all duration-500 [transition-timing-function:var(--ba-ease-s)] ` +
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
