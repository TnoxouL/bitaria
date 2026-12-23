import { useEffect, useMemo, useRef } from "react";
import { Clock, Copy, FileText, RotateCcw } from "lucide-react";
import { usePluginManager } from "../plugins/registry";
import type { LyricBundle } from "../types";
import { openContextMenu } from "../ui/GlobalContextMenu";
import { pushToast } from "../ui/ToastStack";
import { formatDurationMs } from "../utils/format";
import {
  resolveLyricAccentHex,
  resolveLyricFontFamily,
  updateLyricSettings,
  useLyricSettings,
  type LyricAlign,
  type LyricSettings,
} from "../utils/lyricSettingsStore";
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
  overrideSettings?: Partial<LyricSettings>;
  onSeek: (ms: number) => void;
}

function InterludeDots({
  compact,
  align,
  accentGlow,
  isLight,
  progress,
}: {
  compact: boolean;
  align: LyricAlign;
  accentGlow: string;
  isLight: boolean;
  progress?: number;
}) {
  const sizeCls = compact ? "h-2 w-2" : "h-2.5 w-2.5";
  const justifyCls =
    align === "center"
      ? "justify-center"
      : align === "right"
        ? "justify-end pr-1"
        : "justify-start pl-1";
  return (
    <div className={`flex items-center gap-2.5 py-2 ${justifyCls}`} aria-label="间奏等待">
      {[0, 1, 2].map((dotIdx) => {
        const threshold = (dotIdx + 1) / 3;
        const lit = progress === undefined ? true : progress >= threshold - 0.3;
        return (
          <span
            key={dotIdx}
            className={`${sizeCls} ba-amll-dot rounded-full ${isLight ? "bg-zinc-900" : "bg-white"}`}
            style={{
              animationDelay: `${dotIdx * 210}ms`,
              opacity: lit ? 0.92 : 0.25,
              boxShadow: lit && !isLight ? `0 0 12px ${accentGlow}88` : "none",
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
  centered,
  accentGlow = "#fcd34d",
  isLoading = false,
  disableBlur = false,
  disableGlow = false,
  overrideSettings,
  onSeek,
}: AmllLyricsViewProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const globalSettings = useLyricSettings();
  const ls = useMemo<LyricSettings>(
    () => (overrideSettings ? { ...globalSettings, ...overrideSettings } : globalSettings),
    [globalSettings, overrideSettings],
  );

  const effectiveAlign: LyricAlign = centered === true ? "center" : ls.align;
  const effectivePosMs = Math.max(0, positionMs + ls.offsetMs);
  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const cursor = useMemo(
    () => findActiveLyricCursor(timeline, effectivePosMs),
    [timeline, effectivePosMs],
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLElement | null>(null);
  const prevLangKeyRef = useRef(`${showTranslation}:${showRomanization}`);
  const prevLineCountRef = useRef(0);
  const userScrollingUntilRef = useRef<number>(0);
  const resumeTimerRef = useRef<number | null>(null);

  const effectiveIdx = cursor.lineIndex >= 0 ? cursor.lineIndex : 0;
  const firstLineMs = timeline.lines[0]?.startMs ?? 0;
  const showIntroDots =
    ls.interludeDots && timeline.lines.length > 0 && cursor.lineIndex < 0 && firstLineMs >= 1500;
  const introProgress =
    showIntroDots && firstLineMs > 0 ? Math.max(0, Math.min(1, effectivePosMs / firstLineMs)) : 0;

  const anchorRatio =
    ls.verticalAnchor === "top" ? 0.32 : ls.verticalAnchor === "bottom" ? 0.62 : 0.5;
  const fontFamily = resolveLyricFontFamily(ls);
  const activeColorHex = resolveLyricAccentHex(ls.accentMode, accentGlow, isLight);
  const inactiveColorHex = isLight ? "#18181b" : "#ffffff";
  const dimWordColor = isLight ? "rgba(24,24,27,0.32)" : "rgba(255,255,255,0.34)";
  const effectiveGlow = disableGlow ? "off" : ls.glowStrength;
  const effectiveBlur = !disableBlur && ls.blurEnabled && ls.blurStrength > 0;

  const scrollToActiveLine = (instant: boolean) => {
    const container = containerRef.current;
    const activeEl = activeRef.current;
    if (container === null || activeEl === null) return;
    const targetTop =
      activeEl.offsetTop - container.clientHeight * anchorRatio + activeEl.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: instant || ls.scrollStyle === "instant" ? "instant" : "smooth",
    });
  };

  useEffect(() => {
    if (copyMode) return;
    const langKey = `${showTranslation}:${showRomanization}`;
    const langChanged = prevLangKeyRef.current !== langKey;
    const freshLyrics = prevLineCountRef.current === 0 && timeline.lines.length > 0;
    prevLangKeyRef.current = langKey;
    prevLineCountRef.current = timeline.lines.length;

    if (!langChanged && !freshLyrics && Date.now() < userScrollingUntilRef.current) {
      return;
    }

    if (langChanged || freshLyrics) {
      window.requestAnimationFrame(() => scrollToActiveLine(true));
    } else {
      scrollToActiveLine(false);
    }
  }, [
    effectiveIdx,
    timeline.lines.length,
    showTranslation,
    showRomanization,
    copyMode,
    anchorRatio,
    ls.scrollStyle,
  ]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  const markManualScroll = () => {
    if (copyMode) return;
    userScrollingUntilRef.current = Date.now() + 3000;
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      userScrollingUntilRef.current = 0;
      scrollToActiveLine(false);
    }, 3100);
  };

  const alignItemsCls =
    effectiveAlign === "center"
      ? "items-center text-center"
      : effectiveAlign === "right"
        ? "items-end text-right"
        : "items-start text-left";
  const textAlignCls =
    effectiveAlign === "center"
      ? "origin-center text-center"
      : effectiveAlign === "right"
        ? "origin-right text-right"
        : "origin-left text-left";

  if (timeline.lines.length === 0) {
    return (
      <div
        style={{ fontFamily }}
        className={`flex h-full flex-col justify-center gap-3 px-4 ${alignItemsCls}`}
      >
        {ls.interludeDots && (
          <InterludeDots
            compact={compact}
            align={effectiveAlign}
            accentGlow={activeColorHex}
            isLight={isLight}
          />
        )}
        <span className={`text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
          {isLoading || lyric === null ? "正在加载同步歌词..." : "纯音乐或暂未收录时间轴歌词"}
        </span>
      </div>
    );
  }

  const baseActivePx = compact ? Math.max(15, Math.round(ls.fontSizePx * 0.62)) : ls.fontSizePx;
  const baseInactivePx = compact
    ? Math.max(13, Math.round(baseActivePx * 0.86))
    : Math.max(14, Math.round(ls.fontSizePx * 0.78));
  const subPx = Math.max(11, Math.round(baseActivePx * ls.subFontScale));
  const romaPx = Math.max(10, Math.round(baseActivePx * Math.max(0.42, ls.subFontScale * 0.76)));
  const gapPx = compact ? Math.max(10, Math.round(ls.lineGapPx * 0.6)) : ls.lineGapPx;
  const bounceAmp = ls.wordBounce === "bouncy" ? 5.5 : ls.wordBounce === "subtle" ? 2.4 : 0;
  const lineTransition =
    ls.scrollStyle === "instant"
      ? "none"
      : ls.scrollStyle === "spring"
        ? "transform 580ms cubic-bezier(0.22, 1.18, 0.36, 1), opacity 460ms ease, filter 460ms ease"
        : ls.scrollStyle === "focus"
          ? "transform 480ms cubic-bezier(0.16, 1, 0.3, 1), opacity 380ms ease, filter 380ms ease"
          : "transform 340ms ease-out, opacity 320ms ease-out, filter 320ms ease-out";
  const glowShadow =
    effectiveGlow === "strong"
      ? isLight
        ? `0 0 14px ${activeColorHex}44`
        : `0 0 28px ${activeColorHex}99, 0 0 10px ${activeColorHex}66`
      : effectiveGlow === "soft"
        ? isLight
          ? `0 0 8px ${activeColorHex}26`
          : `0 0 18px ${activeColorHex}55`
        : "none";

  return (
    <div
      ref={containerRef}
      onWheel={markManualScroll}
      onTouchStart={markManualScroll}
      onContextMenu={(e) => {
        e.preventDefault();
        const activeLine = timeline.lines[effectiveIdx];
        const activeText = activeLine
          ? [activeLine.text, showTranslation ? activeLine.translation : null]
              .filter(Boolean)
              .join("\n")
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
            {
              label: "歌词提前 0.5 秒",
              icon: Clock,
              onSelect: () => {
                const next = updateLyricSettings({ offsetMs: ls.offsetMs + 500 });
                pushToast(
                  `歌词偏移：${next.offsetMs >= 0 ? "+" : ""}${(next.offsetMs / 1000).toFixed(1)}s`,
                );
              },
            },
            {
              label: "歌词延后 0.5 秒",
              icon: Clock,
              onSelect: () => {
                const next = updateLyricSettings({ offsetMs: ls.offsetMs - 500 });
                pushToast(
                  `歌词偏移：${next.offsetMs >= 0 ? "+" : ""}${(next.offsetMs / 1000).toFixed(1)}s`,
                );
              },
            },
            {
              label: "重置歌词时间偏移",
              icon: RotateCcw,
              disabled: ls.offsetMs === 0,
              onSelect: () => {
                updateLyricSettings({ offsetMs: 0 });
                pushToast("已重置歌词时间偏移");
              },
            },
          ],
        });
      }}
      style={{ fontFamily }}
      className={
        `no-scrollbar relative h-full min-h-0 overflow-y-auto overflow-x-hidden px-3 ` +
        `${copyMode ? "select-text" : ls.fadeMask ? "lyrics-fade-mask" : ""}`
      }
    >
      <div
        style={{ gap: `${gapPx}px` }}
        className={`flex flex-col ${compact ? "py-10" : copyMode ? "pb-16 pt-16" : "py-32"} ${
          effectiveAlign === "center"
            ? "text-center"
            : effectiveAlign === "right"
              ? "text-right"
              : "text-left"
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
              align={effectiveAlign}
              accentGlow={activeColorHex}
              isLight={isLight}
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
            ls.interludeDots &&
            !copyMode &&
            cursor.lineIndex === idx &&
            nextLine !== undefined &&
            gapMs >= 5500 &&
            effectivePosMs - line.startMs >= 2600 &&
            nextLine.startMs - effectivePosMs >= 900;
          const gapProgress =
            inGap && nextLine
              ? Math.max(0, Math.min(1, (effectivePosMs - line.startMs - 2600) / (gapMs - 2600)))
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
                <div
                  className={`text-base font-medium leading-relaxed ${
                    isActive
                      ? isLight
                        ? "text-amber-700"
                        : "text-amber-300"
                      : isLight
                        ? "text-zinc-900"
                        : "text-white"
                  }`}
                >
                  {line.text}
                </div>
                {showRomanization && line.romanization && (
                  <div className={`mt-0.5 text-xs ${isLight ? "text-zinc-500" : "text-white/50"}`}>
                    {line.romanization}
                  </div>
                )}
                {showTranslation && line.translation && (
                  <div className={`mt-0.5 text-sm ${isLight ? "text-zinc-700" : "text-white/75"}`}>
                    {line.translation}
                  </div>
                )}
              </div>
            );
          }

          const maxBlur = compact ? ls.blurStrength * 0.55 : ls.blurStrength;
          const blurPx = isActive || !effectiveBlur ? 0 : Math.min(maxBlur, dist * (maxBlur / 3));
          const minInactiveOpacity = Math.max(0.14, ls.inactiveOpacity * 0.45);
          const opacity = isActive
            ? 1
            : Math.max(minInactiveOpacity, ls.inactiveOpacity - (dist - 1) * 0.08);
          const shiftX =
            !isActive || effectiveAlign === "center" ? 0 : effectiveAlign === "right" ? -3 : 3;
          const depthScale =
            ls.scrollStyle === "focus" && !isActive ? Math.max(0.9, 1 - dist * 0.025) : 1;
          const scaleVal = isActive ? ls.activeScale : depthScale;
          const delayMs = ls.scrollStyle === "spring" ? Math.min(dist * 24, 120) : 0;

          return (
            <div key={lineKey} className="space-y-3">
              <button
                ref={(el) => {
                  if (isFocusedEl) activeRef.current = el;
                }}
                type="button"
                onClick={() => {
                  userScrollingUntilRef.current = 0;
                  onSeek(Math.max(0, line.startMs - ls.offsetMs));
                }}
                style={{
                  filter: blurPx > 0 ? `blur(${blurPx.toFixed(2)}px)` : "none",
                  opacity,
                  transform: `translate3d(${shiftX}px, 0, 0) scale(${scaleVal.toFixed(3)})`,
                  transition: lineTransition,
                  transitionDelay: `${delayMs}ms`,
                }}
                className={
                  `group/line relative block w-full cursor-pointer rounded-xl px-1.5 py-0.5 ` +
                  `hover:!opacity-100 hover:!blur-none ${textAlignCls}`
                }
              >
                {ls.hoverTimestamp && !compact && (
                  <span
                    className={
                      "pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 " +
                      "font-mono text-[10px] opacity-0 transition-opacity duration-200 " +
                      "group-hover/line:opacity-100 " +
                      (effectiveAlign === "right" ? "left-1" : "right-1") +
                      (isLight
                        ? " bg-black/[0.06] text-zinc-600"
                        : " bg-white/[0.10] text-zinc-300")
                    }
                  >
                    {formatDurationMs(line.startMs)}
                  </span>
                )}

                <div
                  style={{
                    fontSize: `${isActive ? baseActivePx : baseInactivePx}px`,
                    fontWeight: ls.fontWeight,
                    letterSpacing: `${ls.letterSpacingPx}px`,
                    color: isActive ? activeColorHex : inactiveColorHex,
                    textShadow:
                      isActive && (!ls.wordByWord || line.words.length === 0) ? glowShadow : "none",
                  }}
                  className="leading-snug"
                >
                  {ls.wordByWord && isActive && cursor.lineIndex >= 0 && line.words.length > 0 ? (
                    <span>
                      {line.words.map((word, wIdx) => {
                        const passed = wIdx < cursor.wordIndex;
                        const activeWord = wIdx === cursor.wordIndex;
                        const progressRatio = passed ? 1 : activeWord ? cursor.wordProgress : 0;
                        const isLongNote =
                          ls.longNoteGlow && activeWord && word.durationMs >= 650 && progressRatio > 0.1;
                        const liftPx =
                          activeWord && bounceAmp > 0
                            ? -bounceAmp * Math.sin(progressRatio * Math.PI)
                            : 0;
                        const longScale = isLongNote
                          ? 1 + 0.06 * Math.sin(progressRatio * Math.PI)
                          : 1;
                        const sweepPct = Math.round(progressRatio * 100);
                        const lit = effectiveGlow !== "off" && (progressRatio > 0.15 || isLongNote);
                        const wordShadow = isLongNote
                          ? isLight
                            ? `0 0 12px ${activeColorHex}66`
                            : `0 0 26px ${activeColorHex}cc, 0 0 10px ${activeColorHex}88`
                          : lit
                            ? glowShadow
                            : "none";

                        if (ls.karaokeSweep && activeWord) {
                          return (
                            <span
                              key={`${word.startMs}-${wIdx}`}
                              className="inline-block whitespace-pre-wrap transition-transform duration-150"
                              style={{
                                backgroundImage:
                                  `linear-gradient(90deg, ${activeColorHex} ${sweepPct}%, ` +
                                  `${dimWordColor} ${Math.min(100, sweepPct + 18)}%)`,
                                WebkitBackgroundClip: "text",
                                backgroundClip: "text",
                                color: "transparent",
                                transform: `translateY(${liftPx.toFixed(2)}px) scale(${longScale.toFixed(3)})`,
                                filter:
                                  wordShadow !== "none"
                                    ? `drop-shadow(0 0 ${isLongNote ? "10px" : "6px"} ${activeColorHex}77)`
                                    : "none",
                              }}
                            >
                              {word.text}
                            </span>
                          );
                        }

                        return (
                          <span
                            key={`${word.startMs}-${wIdx}`}
                            className={
                              "inline-block whitespace-pre-wrap " +
                              "transition-[opacity,transform,text-shadow] duration-150"
                            }
                            style={{
                              color: activeColorHex,
                              opacity: 0.34 + 0.66 * progressRatio,
                              transform: `translateY(${liftPx.toFixed(2)}px) scale(${longScale.toFixed(3)})`,
                              textShadow: wordShadow,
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
                  <div
                    style={{
                      fontSize: `${romaPx}px`,
                      letterSpacing: `${Math.max(0, ls.letterSpacingPx * 0.5)}px`,
                    }}
                    className={`mt-1 font-normal ${isLight ? "text-zinc-500" : "text-white/55"}`}
                  >
                    {line.romanization}
                  </div>
                )}

                {showTranslation && line.translation && (
                  <div
                    style={{
                      fontSize: `${subPx}px`,
                      letterSpacing: `${Math.max(0, ls.letterSpacingPx * 0.5)}px`,
                    }}
                    className={`mt-1 font-normal ${
                      isLight
                        ? isActive
                          ? "text-zinc-700"
                          : "text-zinc-500"
                        : isActive
                          ? "text-white/80"
                          : "text-white/48"
                    }`}
                  >
                    {line.translation}
                  </div>
                )}
              </button>

              {inGap && (
                <InterludeDots
                  compact={compact}
                  align={effectiveAlign}
                  accentGlow={activeColorHex}
                  isLight={isLight}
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
