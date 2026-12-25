import { useEffect, useMemo, useRef, useState } from "react";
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
import {
  findActiveLyricCursor,
  parseLyricBundle,
  type SyncedLyricLine,
  type SyncedLyricWord,
} from "../utils/lyrics";

interface AmllLyricsViewProps {
  lyric: LyricBundle | null;
  positionMs: number;
  isPlaying?: boolean;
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

function synthesizeLineWords(
  line: SyncedLyricLine,
  nextLine: SyncedLyricLine | undefined,
): SyncedLyricWord[] {
  if (line.words.length > 0) return line.words;
  const raw = line.text.trim();
  if (raw.length === 0) return [];
  const tokens = raw.match(/[A-Za-z0-9'’-]+\s*|./gu) ?? Array.from(raw);
  if (tokens.length === 0) return [];
  const rawDur =
    line.durationMs && line.durationMs > 0
      ? line.durationMs
      : nextLine
        ? Math.max(900, nextLine.startMs - line.startMs)
        : 3600;
  const estVocalDur = Math.max(1200, Math.min(7200, tokens.length * 340));
  const totalDur = Math.min(estVocalDur, Math.max(900, rawDur * 0.86));
  const totalWeight = tokens.reduce((acc, tk) => acc + Math.max(1, tk.trim().length * 0.75), 0);
  let cursorMs = line.startMs;
  return tokens.map((tk) => {
    const weight = Math.max(1, tk.trim().length * 0.75);
    const dur = Math.max(80, Math.round((totalDur * weight) / totalWeight));
    const word: SyncedLyricWord = {
      startMs: cursorMs,
      durationMs: dur,
      endMs: cursorMs + dur,
      text: tk,
    };
    cursorMs += dur;
    return word;
  });
}

function InterludeDots({
  compact,
  align,
  accentGlow,
  isLight,
  progress,
  isPlaying = true,
}: {
  compact: boolean;
  align: LyricAlign;
  accentGlow: string;
  isLight: boolean;
  progress?: number;
  isPlaying?: boolean;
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
            className={
              `${sizeCls} ${isPlaying ? "ba-amll-dot" : ""} rounded-full ` +
              (isLight ? "bg-zinc-900" : "bg-white")
            }
            style={{
              animationDelay: `${dotIdx * 210}ms`,
              animationPlayState: isPlaying ? "running" : "paused",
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
  isPlaying,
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

  const [smoothPosMs, setSmoothPosMs] = useState(positionMs);
  const lastSyncRef = useRef<{ pos: number; ts: number; moving: boolean }>({
    pos: positionMs,
    ts: performance.now(),
    moving: false,
  });

  useEffect(() => {
    const now = performance.now();
    const delta = positionMs - lastSyncRef.current.pos;
    const inferredMoving = isPlaying ?? (delta > 0 && delta < 2500);
    lastSyncRef.current = { pos: positionMs, ts: now, moving: inferredMoving };
    setSmoothPosMs(positionMs);
  }, [positionMs, isPlaying]);

  useEffect(() => {
    if (copyMode || !ls.wordByWord) return undefined;
    let rafId = 0;
    const tick = (now: number) => {
      const sync = lastSyncRef.current;
      if (sync.moving) {
        const elapsed = Math.min(600, Math.max(0, now - sync.ts));
        setSmoothPosMs(sync.pos + elapsed);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [copyMode, ls.wordByWord]);

  const effectiveAlign: LyricAlign = centered === true ? "center" : ls.align;
  const effectivePosMs = Math.max(0, smoothPosMs + ls.offsetMs);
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
  const springRef = useRef<{
    rafId: number | null;
    y: number;
    v: number;
    target: number;
    lastTs: number;
  }>({ rafId: null, y: 0, v: 0, target: 0, lastTs: 0 });
  const [scrollWave, setScrollWave] = useState(0);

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

  const stopSpring = () => {
    if (springRef.current.rafId !== null) {
      window.cancelAnimationFrame(springRef.current.rafId);
      springRef.current.rafId = null;
    }
    springRef.current.v = 0;
    setScrollWave(0);
  };

  const animateScrollToActive = (instant: boolean) => {
    const container = containerRef.current;
    const activeEl = activeRef.current;
    if (container === null || activeEl === null) return;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const rawTarget =
      activeEl.offsetTop - container.clientHeight * anchorRatio + activeEl.clientHeight / 2;
    const target = Math.min(maxScroll, Math.max(0, rawTarget));

    if (instant || ls.scrollStyle === "instant") {
      stopSpring();
      container.scrollTop = target;
      springRef.current.y = target;
      springRef.current.target = target;
      return;
    }

    const sp = springRef.current;
    sp.y = container.scrollTop;
    sp.target = target;
    sp.lastTs = performance.now();

    if (sp.rafId !== null) return;

    const stiffness = ls.scrollStyle === "spring" ? 135 : ls.scrollStyle === "focus" ? 150 : 105;
    const damping = ls.scrollStyle === "spring" ? 15.5 : ls.scrollStyle === "focus" ? 19 : 21;

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - sp.lastTs) / 1000));
      sp.lastTs = now;
      const force = -stiffness * (sp.y - sp.target) - damping * sp.v;
      sp.v += force * dt;
      sp.y += sp.v * dt;

      if (containerRef.current) {
        containerRef.current.scrollTop = sp.y;
      }

      if (ls.scrollStyle === "spring") {
        const wave = Math.max(-1, Math.min(1, sp.v / 900));
        setScrollWave(Math.abs(wave) > 0.02 ? wave : 0);
      } else {
        setScrollWave(0);
      }

      if (Math.abs(sp.y - sp.target) < 0.6 && Math.abs(sp.v) < 6) {
        if (containerRef.current) containerRef.current.scrollTop = sp.target;
        sp.y = sp.target;
        sp.v = 0;
        sp.rafId = null;
        setScrollWave(0);
        return;
      }
      sp.rafId = window.requestAnimationFrame(step);
    };

    sp.rafId = window.requestAnimationFrame(step);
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
      window.requestAnimationFrame(() => animateScrollToActive(true));
    } else {
      animateScrollToActive(false);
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
      stopSpring();
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  const markManualScroll = () => {
    if (copyMode) return;
    stopSpring();
    userScrollingUntilRef.current = Date.now() + 3000;
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      userScrollingUntilRef.current = 0;
      animateScrollToActive(false);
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
            isPlaying={isPlaying}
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
  const bounceAmp = ls.wordBounce === "bouncy" ? 9.5 : ls.wordBounce === "subtle" ? 4.5 : 0;
  const lineTransition =
    ls.scrollStyle === "instant"
      ? "none"
      : ls.scrollStyle === "spring"
        ? "transform 520ms cubic-bezier(0.22, 1.28, 0.36, 1), opacity 420ms ease, filter 420ms ease"
        : ls.scrollStyle === "focus"
          ? "transform 460ms cubic-bezier(0.16, 1, 0.3, 1), opacity 360ms ease, filter 360ms ease"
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
              isPlaying={isPlaying}
            />
          </div>
        )}

        {timeline.lines.map((line, idx) => {
          const dist = Math.abs(idx - effectiveIdx);
          const signedDist = idx - effectiveIdx;
          const isActive = cursor.lineIndex >= 0 ? idx === cursor.lineIndex : idx === 0;
          const isFocusedEl = !showIntroDots && idx === effectiveIdx;
          const lineKey = `${line.startMs}-${idx}`;

          const nextLine = timeline.lines[idx + 1];
          const activeWords =
            ls.wordByWord && isActive && cursor.lineIndex >= 0
              ? synthesizeLineWords(line, nextLine)
              : [];
          const lineVocalEndMs =
            line.words.length > 0
              ? line.words[line.words.length - 1].endMs
              : activeWords.length > 0
                ? activeWords[activeWords.length - 1].endMs
                : line.startMs +
                  Math.min(
                    nextLine ? Math.max(1000, (nextLine.startMs - line.startMs) * 0.82) : 3200,
                    Math.max(1200, line.text.trim().length * 340),
                  );
          const interludeStartMs = lineVocalEndMs + 250;
          const interludeSpanMs = nextLine ? nextLine.startMs - interludeStartMs : 0;
          const inGap =
            ls.interludeDots &&
            !copyMode &&
            cursor.lineIndex === idx &&
            nextLine !== undefined &&
            interludeSpanMs >= 2200 &&
            effectivePosMs >= interludeStartMs &&
            nextLine.startMs - effectivePosMs >= 900;
          const gapProgress =
            inGap && nextLine && interludeSpanMs > 0
              ? Math.max(0, Math.min(1, (effectivePosMs - interludeStartMs) / interludeSpanMs))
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
            !isActive || effectiveAlign === "center" ? 0 : effectiveAlign === "right" ? -4 : 4;
          const waveY =
            ls.scrollStyle === "spring" && scrollWave !== 0
              ? Math.max(-22, Math.min(22, scrollWave * signedDist * 6.5))
              : 0;
          const depthScale =
            ls.scrollStyle === "focus" && !isActive ? Math.max(0.84, 1 - dist * 0.045) : 1;
          const scaleVal = isActive ? ls.activeScale : depthScale;

          let activeWordIdx = -1;
          let activeWordProgress = 0;
          if (activeWords.length > 0) {
            if (line.words.length > 0) {
              if (effectivePosMs >= lineVocalEndMs) {
                activeWordIdx = activeWords.length - 1;
                activeWordProgress = 1;
              } else {
                activeWordIdx = cursor.wordIndex;
                activeWordProgress = cursor.wordProgress;
              }
            } else {
              for (let w = 0; w < activeWords.length; w += 1) {
                if (effectivePosMs >= activeWords[w].startMs) {
                  activeWordIdx = w;
                } else {
                  break;
                }
              }
              if (activeWordIdx >= 0) {
                const aw = activeWords[activeWordIdx];
                activeWordProgress =
                  aw.durationMs > 0
                    ? Math.min(1, Math.max(0, (effectivePosMs - aw.startMs) / aw.durationMs))
                    : 1;
              }
            }
          }

          const contentWidthStyle =
            scaleVal > 1 ? `${(100 / scaleVal).toFixed(2)}%` : "100%";
          const contentAlignMargin =
            effectiveAlign === "center"
              ? "mx-auto"
              : effectiveAlign === "right"
                ? "ml-auto"
                : "";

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
                  transform: `translate3d(0, ${waveY.toFixed(1)}px, 0)`,
                  transition: waveY !== 0 ? "opacity 320ms ease, filter 320ms ease" : lineTransition,
                }}
                className={
                  `group/line relative block w-full cursor-pointer rounded-xl py-0.5 ` +
                  `${compact ? "px-1.5" : effectiveAlign === "right" ? "pl-14 pr-2" : "pl-2 pr-14"} ` +
                  `hover:!opacity-100 hover:!blur-none`
                }
              >
                {ls.hoverTimestamp && !compact && (
                  <span
                    className={
                      "pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 whitespace-nowrap " +
                      "rounded-full px-2 py-0.5 font-mono text-[10px] opacity-0 transition-opacity duration-200 " +
                      "group-hover/line:opacity-100 " +
                      (effectiveAlign === "right" ? "left-2" : "right-2") +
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
                    maxWidth: contentWidthStyle,
                    transform: `translate3d(${shiftX}px, 0, 0) scale(${scaleVal.toFixed(3)})`,
                    transition: lineTransition,
                  }}
                  className={`${contentAlignMargin} ${textAlignCls}`}
                >
                <div
                  style={{
                    fontSize: `${isActive ? baseActivePx : baseInactivePx}px`,
                    fontWeight: ls.fontWeight,
                    letterSpacing: `${ls.letterSpacingPx}px`,
                    color: isActive ? activeColorHex : inactiveColorHex,
                    textShadow:
                      isActive && activeWords.length === 0 ? glowShadow : "none",
                  }}
                  className="leading-snug"
                >
                  {activeWords.length > 0 ? (
                    <span>
                      {activeWords.map((word, wIdx) => {
                        const passed = wIdx < activeWordIdx;
                        const activeWord = wIdx === activeWordIdx;
                        const progressRatio = passed ? 1 : activeWord ? activeWordProgress : 0;
                        const isLongNote =
                          ls.longNoteGlow && activeWord && word.durationMs >= 600 && progressRatio > 0.08;
                        const liftPx =
                          activeWord && bounceAmp > 0
                            ? -bounceAmp * Math.sin(progressRatio * Math.PI)
                            : 0;
                        const bounceScale =
                          activeWord && bounceAmp > 0
                            ? 1 + (ls.wordBounce === "bouncy" ? 0.075 : 0.035) * Math.sin(progressRatio * Math.PI)
                            : isLongNote
                              ? 1 + 0.06 * Math.sin(progressRatio * Math.PI)
                              : 1;
                        const sweepPct = Math.round(progressRatio * 100);
                        const lit = effectiveGlow !== "off" && (progressRatio > 0.12 || isLongNote);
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
                              className="inline-block whitespace-pre-wrap"
                              style={{
                                backgroundImage:
                                  `linear-gradient(90deg, ${activeColorHex} ${sweepPct}%, ` +
                                  `${dimWordColor} ${Math.min(100, sweepPct + 16)}%)`,
                                WebkitBackgroundClip: "text",
                                backgroundClip: "text",
                                color: "transparent",
                                transform: `translate3d(0, ${liftPx.toFixed(2)}px, 0) scale(${bounceScale.toFixed(3)})`,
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
                            className="inline-block whitespace-pre-wrap"
                            style={{
                              color: activeColorHex,
                              opacity: passed ? 1 : 0.34 + 0.66 * progressRatio,
                              transform: `translate3d(0, ${liftPx.toFixed(2)}px, 0) scale(${bounceScale.toFixed(3)})`,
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
                </div>
              </button>

              {inGap && (
                <InterludeDots
                  compact={compact}
                  align={effectiveAlign}
                  accentGlow={activeColorHex}
                  isLight={isLight}
                  progress={gapProgress}
                  isPlaying={isPlaying}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
