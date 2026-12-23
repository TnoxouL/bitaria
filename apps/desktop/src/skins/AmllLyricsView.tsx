import { useEffect, useMemo, useRef } from "react";
import { Copy, FileText } from "lucide-react";
import type { LyricBundle } from "../types";
import { openContextMenu } from "../ui/GlobalContextMenu";
import { pushToast } from "../ui/ToastStack";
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
  isLoading?: boolean;
  disableBlur?: boolean;
  disableGlow?: boolean;
  lyricScale?: "compact" | "standard" | "large" | "xlarge";
  lyricWeight?: "normal" | "semibold" | "bold";
  lyricSpacing?: "tight" | "normal" | "relaxed";
  onSeek: (ms: number) => void;
}

function InterludeDots({
  compact,
  centered,
  accentGlow,
  progress,
}: {
  compact: boolean;
  centered: boolean;
  accentGlow: string;
  progress?: number;
}) {
  const sizeCls = compact ? "h-2 w-2" : "h-2.5 w-2.5";
  return (
    <div
      className={`flex items-center gap-2.5 py-2 ${centered ? "justify-center" : "justify-start pl-1"}`}
      aria-label="间奏等待"
    >
      {[0, 1, 2].map((dotIdx) => {
        const threshold = (dotIdx + 1) / 3;
        const lit = progress === undefined ? true : progress >= threshold - 0.3;
        return (
          <span
            key={dotIdx}
            className={`${sizeCls} ba-amll-dot rounded-full bg-white`}
            style={{
              animationDelay: `${dotIdx * 210}ms`,
              opacity: lit ? 0.92 : 0.25,
              boxShadow: lit ? `0 0 12px ${accentGlow}88` : "none",
            }}
          />
        );
      })}
    </div>
  );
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
  isLoading = false,
  disableBlur = false,
  disableGlow = false,
  lyricScale = "standard",
  lyricWeight = "semibold",
  lyricSpacing = "normal",
  onSeek,
}: AmllLyricsViewProps) {
  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const cursor = useMemo(() => findActiveLyricCursor(timeline, positionMs), [timeline, positionMs]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLElement | null>(null);
  const prevLangKeyRef = useRef(`${showTranslation}:${showRomanization}`);
  const prevLineCountRef = useRef(0);

  const effectiveIdx = cursor.lineIndex >= 0 ? cursor.lineIndex : 0;
  const firstLineMs = timeline.lines[0]?.startMs ?? 0;
  const showIntroDots = timeline.lines.length > 0 && cursor.lineIndex < 0 && firstLineMs >= 1500;
  const introProgress =
    showIntroDots && firstLineMs > 0 ? Math.max(0, Math.min(1, positionMs / firstLineMs)) : 0;

  useEffect(() => {
    if (copyMode) return;
    const container = containerRef.current;
    const activeEl = activeRef.current;
    if (container === null || activeEl === null) return;

    const langKey = `${showTranslation}:${showRomanization}`;
    const langChanged = prevLangKeyRef.current !== langKey;
    const freshLyrics = prevLineCountRef.current === 0 && timeline.lines.length > 0;
    prevLangKeyRef.current = langKey;
    prevLineCountRef.current = timeline.lines.length;

    const scrollToActive = () => {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: langChanged || freshLyrics ? "instant" : "smooth",
      });
    };

    if (langChanged || freshLyrics) {
      window.requestAnimationFrame(scrollToActive);
    } else {
      scrollToActive();
    }
  }, [effectiveIdx, timeline.lines.length, showTranslation, showRomanization, copyMode]);

  if (timeline.lines.length === 0) {
    return (
      <div
        className={`flex h-full flex-col justify-center gap-3 px-4 ${
          centered ? "items-center text-center" : "items-start text-left"
        }`}
      >
        <InterludeDots compact={compact} centered={centered} accentGlow={accentGlow} />
        <span className="text-xs text-zinc-400">
          {isLoading || lyric === null ? "正在加载同步歌词..." : "纯音乐或暂未收录时间轴歌词"}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => {
        e.preventDefault();
        const activeLine = timeline.lines[effectiveIdx];
        const activeText = activeLine
          ? [activeLine.text, showTranslation ? activeLine.translation : null].filter(Boolean).join("\n")
          : "";
        const fullText = timeline.lines
          .map((l) => [l.text, showTranslation ? l.translation : null].filter(Boolean).join("\n"))
          .join("\n\n");
        openContextMenu({
          x: e.clientX,
          y: e.clientY,
          title: "歌词操作",
          items: [
            {
              label: "复制当前高亮歌词",
              icon: Copy,
              disabled: activeText === "",
              onSelect: () =>
                void navigator.clipboard
                  ?.writeText(activeText)
                  .then(() => pushToast("已复制当前歌词"))
                  .catch(() => {}),
            },
            {
              label: "复制全部歌词",
              icon: FileText,
              disabled: fullText === "",
              onSelect: () =>
                void navigator.clipboard
                  ?.writeText(fullText)
                  .then(() => pushToast("已复制全部歌词"))
                  .catch(() => {}),
            },
          ],
        });
      }}
      className={
        `no-scrollbar relative h-full min-h-0 overflow-y-auto overflow-x-hidden px-3 ` +
        `${copyMode ? "select-text" : "lyrics-fade-mask"}`
      }
    >
      <div
        className={`space-y-5 ${compact ? "py-10" : copyMode ? "pb-16 pt-16" : "py-28"} ${
          centered ? "text-center" : "text-left"
        }`}
      >
        {showIntroDots && !copyMode && (
          <div
            ref={(el) => {
              if (cursor.lineIndex < 0) activeRef.current = el;
            }}
          >
            <InterludeDots
              compact={compact}
              centered={centered}
              accentGlow={accentGlow}
              progress={introProgress}
            />
          </div>
        )}

        {timeline.lines.map((line, idx) => {
          const dist = Math.abs(idx - effectiveIdx);
          const isActive = cursor.lineIndex >= 0 ? idx === cursor.lineIndex : idx === 0;
          const isFocusedEl = !showIntroDots && idx === effectiveIdx;
          const lineKey = `${line.startMs}-${idx}`;

          const nextLine = timeline.lines[idx + 1];
          const gapMs = nextLine ? nextLine.startMs - line.startMs : 0;
          const inGap =
            !copyMode &&
            cursor.lineIndex === idx &&
            nextLine !== undefined &&
            gapMs >= 5500 &&
            positionMs - line.startMs >= 2600 &&
            nextLine.startMs - positionMs >= 900;
          const gapProgress =
            inGap && nextLine
              ? Math.max(0, Math.min(1, (positionMs - line.startMs - 2600) / (gapMs - 2600)))
              : 0;

          if (copyMode) {
            return (
              <div
                key={lineKey}
                ref={(el) => {
                  if (isActive) activeRef.current = el;
                }}
                className="select-text rounded-xl px-2 py-1"
              >
                <div className={`text-base font-medium leading-relaxed ${isActive ? "text-amber-300" : "text-white"}`}>
                  {line.text}
                </div>
                {showRomanization && line.romanization && (
                  <div className="mt-0.5 text-xs text-white/50">{line.romanization}</div>
                )}
                {showTranslation && line.translation && (
                  <div className="mt-0.5 text-sm text-white/75">{line.translation}</div>
                )}
              </div>
            );
          }

          const blurPx =
            isActive || disableBlur ? 0 : Math.min(compact ? 1.2 : 2.4, dist * (compact ? 0.4 : 0.8));
          const opacity = isActive ? 1 : Math.max(0.26, 0.58 - dist * 0.11);
          const weightCls =
            lyricWeight === "normal"
              ? "font-normal"
              : lyricWeight === "bold"
                ? "font-bold"
                : "font-semibold";
          const lineSizeCls = compact
            ? isActive
              ? "text-base"
              : "text-sm"
            : lyricScale === "compact"
              ? isActive
                ? "text-xl md:text-2xl"
                : "text-base md:text-lg"
              : lyricScale === "large"
                ? isActive
                  ? "text-3xl md:text-4xl"
                  : "text-xl md:text-2xl"
                : lyricScale === "xlarge"
                  ? isActive
                    ? "text-4xl md:text-[42px]"
                    : "text-2xl md:text-3xl"
                  : isActive
                    ? "text-2xl md:text-3xl"
                    : "text-lg md:text-xl";

          const spacingCls =
            lyricSpacing === "tight"
              ? "space-y-1.5"
              : lyricSpacing === "relaxed"
                ? "space-y-5"
                : "space-y-3";

          return (
            <div key={lineKey} className={spacingCls}>
              <button
                ref={(el) => {
                  if (isFocusedEl) activeRef.current = el;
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
                <div className={`${weightCls} leading-snug tracking-tight text-white ${lineSizeCls}`}>
                  {isActive && cursor.lineIndex >= 0 && line.words.length > 0 ? (
                    <span>
                      {line.words.map((word, wIdx) => {
                        const passed = wIdx < cursor.wordIndex;
                        const activeWord = wIdx === cursor.wordIndex;
                        const progressRatio = passed ? 1 : activeWord ? cursor.wordProgress : 0;
                        const wordOpacity = 0.36 + 0.64 * progressRatio;
                        const liftPx = activeWord ? -2 * Math.sin(progressRatio * Math.PI) : 0;
                        const lit = !disableGlow && progressRatio > 0.15;
                        return (
                          <span
                            key={`${word.startMs}-${wIdx}`}
                            className={
                              "inline-block whitespace-pre-wrap " +
                              "transition-[opacity,transform,text-shadow] duration-150"
                            }
                            style={{
                              opacity: wordOpacity,
                              transform: `translateY(${liftPx.toFixed(2)}px)`,
                              textShadow: lit ? `0 0 22px ${accentGlow}66` : "none",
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

              {inGap && (
                <InterludeDots
                  compact={compact}
                  centered={centered}
                  accentGlow={accentGlow}
                  progress={gapProgress}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
