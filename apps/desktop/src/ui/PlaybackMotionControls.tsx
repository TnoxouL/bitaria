import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useTrackRedCount } from "../hooks/useTrackChorus";

export function useTrackSpecFlash(trackKey: string | null, specKey: string, durationMs = 3500): boolean {
  const [flashing, setFlashing] = useState(false);
  const lastRef = useRef<string>("");

  useEffect(() => {
    if (!trackKey) return undefined;
    const token = `${trackKey}::${specKey}`;
    if (token === lastRef.current) return undefined;
    lastRef.current = token;
    setFlashing(true);
    const timer = window.setTimeout(() => setFlashing(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [trackKey, specKey, durationMs]);

  return flashing;
}

export function LyricDualTogglePill({
  showTranslation,
  showRomanization,
  onToggleTranslation,
  onToggleRomanization,
  isLight = false,
  accent = "default",
}: {
  showTranslation: boolean;
  showRomanization: boolean;
  onToggleTranslation: () => void;
  onToggleRomanization: () => void;
  isLight?: boolean;
  accent?: "default" | "amber";
}) {
  function cycleMode() {
    if (showTranslation && !showRomanization) {
      onToggleRomanization();
    } else if (showTranslation && showRomanization) {
      onToggleTranslation();
    } else if (!showTranslation && showRomanization) {
      onToggleRomanization();
    } else {
      onToggleTranslation();
    }
  }

  const anyActive = showTranslation || showRomanization;
  const onText = isLight
    ? "font-semibold text-zinc-950"
    : accent === "amber"
      ? "font-semibold text-amber-200"
      : "font-semibold text-white";
  const offText = isLight ? "text-zinc-400/75" : "text-zinc-500";
  const slashText = isLight ? "text-zinc-400/50" : "text-zinc-600";
  const shellCls = isLight
    ? anyActive
      ? "bg-black/[0.06] hover:bg-black/[0.10]"
      : "bg-transparent hover:bg-black/[0.05]"
    : anyActive
      ? "bg-white/[0.10] hover:bg-white/[0.15]"
      : "bg-transparent hover:bg-white/[0.08]";

  const modeHint =
    showTranslation && showRomanization
      ? "当前：翻译 + 音译（点击切换为仅音译）"
      : showTranslation
        ? "当前：仅翻译（点击切换为翻译 + 音译）"
        : showRomanization
          ? "当前：仅音译（点击关闭）"
          : "当前：已关闭（点击开启翻译）";

  return (
    <button
      type="button"
      onClick={cycleMode}
      className={
        `ba-btn inline-flex h-8 cursor-pointer items-center gap-0.5 rounded-full ` +
        `px-2.5 text-[11px] tracking-tight ${shellCls}`
      }
      title={modeHint}
      aria-label={modeHint}
    >
      <span className={`transition-colors duration-200 ${showTranslation ? onText : offText}`}>译</span>
      <span className={`text-[10px] ${slashText}`}>/</span>
      <span className={`transition-colors duration-200 ${showRomanization ? onText : offText}`}>音</span>
    </button>
  );
}

interface MorphPlayPauseButtonProps {
  isPlaying: boolean;
  onClick: () => void;
  size?: "md" | "lg";
  variant?: "panel" | "editorial";
  isLight?: boolean;
  title?: string;
}

export function MorphPlayPauseButton({
  isPlaying,
  onClick,
  size = "md",
  variant = "panel",
  isLight = false,
  title,
}: MorphPlayPauseButtonProps) {
  const dim = size === "lg" ? "h-14 w-14" : "h-12 w-12";
  const iconDim = size === "lg" ? "h-[22px] w-[22px]" : "h-[19px] w-[19px]";

  const surface = isLight
    ? "bg-gradient-to-b from-white to-zinc-100/95 text-zinc-900 ring-1 ring-black/[0.08] " +
      "shadow-[0_4px_12px_rgba(15,23,42,0.10),inset_0_1px_0_rgba(255,255,255,0.95)] " +
      "hover:shadow-[0_6px_16px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)]"
    : variant === "editorial"
      ? "bg-gradient-to-b from-amber-100 to-amber-300 text-stone-950 ring-1 ring-white/40 " +
        "shadow-[0_6px_18px_-4px_rgba(253,230,138,0.28),inset_0_1px_0_rgba(255,255,255,0.75)] " +
        "hover:from-amber-50 hover:to-amber-200"
      : "bg-gradient-to-b from-white to-zinc-200 text-zinc-950 ring-1 ring-white/50 " +
        "shadow-[0_6px_16px_-4px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.9)] " +
        "hover:from-white hover:to-zinc-100";

  return (
    <button
      type="button"
      onClick={onClick}
      data-playing={isPlaying ? "true" : "false"}
      className={
        `ba-play-morph-btn group relative flex ${dim} cursor-pointer items-center ` +
        `justify-center rounded-full ${surface}`
      }
      title={title ?? (isPlaying ? "暂停" : "播放")}
      aria-label={isPlaying ? "暂停" : "播放"}
    >
      <Play
        className={
          `${iconDim} absolute translate-x-[1.5px] transition-all duration-200 ` +
          (isPlaying ? "scale-75 opacity-0" : "scale-100 opacity-100")
        }
        fill="currentColor"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Pause
        className={
          `${iconDim} absolute transition-all duration-200 ` +
          (isPlaying ? "scale-100 opacity-100" : "scale-75 opacity-0")
        }
        fill="currentColor"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </button>
  );
}

interface TactileSkipButtonProps {
  direction: "prev" | "next";
  onClick: () => void;
  size?: "md" | "lg";
  isLight?: boolean;
  title?: string;
}

export function TactileSkipButton({
  direction,
  onClick,
  size = "md",
  isLight = false,
  title,
}: TactileSkipButtonProps) {
  const dim = size === "lg" ? "h-10 w-10" : "h-9 w-9";
  const tone = isLight
    ? "text-zinc-700 hover:bg-black/[0.06] hover:text-zinc-950"
    : "text-zinc-200 hover:bg-white/[0.10] hover:text-white";
  const nudgeClass = direction === "prev" ? "ba-skip-prev" : "ba-skip-next";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`ba-btn ${nudgeClass} flex ${dim} cursor-pointer items-center justify-center rounded-full ${tone}`}
      title={title ?? (direction === "prev" ? "上一首" : "下一首")}
    >
      {direction === "prev" ? (
        <SkipBack className="h-[18px] w-[18px]" fill="currentColor" />
      ) : (
        <SkipForward className="h-[18px] w-[18px]" fill="currentColor" />
      )}
    </button>
  );
}

interface TactileLikeButtonProps {
  isLiked: boolean;
  onClick: () => void;
  size?: "sm" | "md";
  isLight?: boolean;
}

export function TactileLikeButton({
  isLiked,
  onClick,
  size = "sm",
  isLight = false,
}: TactileLikeButtonProps) {
  const [popping, setPopping] = useState(false);
  const prevLikedRef = useRef(isLiked);
  const redCountDesc = useTrackRedCount();
  const maskId = useId();
  const hasCount = redCountDesc !== "";

  useEffect(() => {
    if (isLiked && !prevLikedRef.current) {
      setPopping(true);
      const timer = window.setTimeout(() => setPopping(false), 380);
      prevLikedRef.current = isLiked;
      return () => window.clearTimeout(timer);
    }
    prevLikedRef.current = isLiked;
    return undefined;
  }, [isLiked]);

  const dim = size === "md" ? "h-10 w-10" : "h-8 w-8";
  const iconSize = size === "md" ? "h-[21px] w-[21px]" : "h-[18px] w-[18px]";
  const tone = isLiked
    ? isLight
      ? "text-[#ff3a4e] hover:bg-rose-500/10"
      : "text-[#ff3b4e] hover:bg-rose-500/15"
    : isLight
      ? "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"
      : "text-zinc-400 hover:bg-white/[0.10] hover:text-white";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`ba-btn flex ${dim} cursor-pointer items-center justify-center rounded-full ${tone}`}
      title={isLiked ? "取消红心" : "红心喜欢"}
    >
      <span className="relative inline-flex items-center justify-center">
        <svg
          viewBox="0 0 24 24"
          className={`${iconSize} ${popping ? "ba-heart-pop" : ""}`}
          aria-hidden="true"
        >
          {hasCount && (
            <defs>
              <mask id={maskId}>
                <rect x="0" y="0" width="24" height="24" fill="white" />
                <circle cx="20.4" cy="5.4" r="6.0" fill="black" />
              </mask>
            </defs>
          )}
          <path
            mask={hasCount ? `url(#${maskId})` : undefined}
            fill={isLiked ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={isLiked ? 0 : 2.1}
            strokeLinecap="round"
            strokeLinejoin="round"
            d={
              "M12 21.1c-.62 0-1.22-.22-1.69-.61C5.2 16.32 1.6 13.08 1.6 8.65 " +
              "1.6 5.08 4.34 2.5 7.75 2.5c1.82 0 3.45.82 4.25 2.12 " +
              "C12.8 3.32 14.43 2.5 16.25 2.5c3.41 0 6.15 2.58 6.15 6.15 " +
              "0 4.43-3.6 7.67-8.71 11.84-.47.39-1.07.61-1.69.61z"
            }
          />
        </svg>
        {hasCount && (
          <span
            className={
              "pointer-events-none absolute -top-[1px] left-[62%] whitespace-nowrap " +
              "text-[9px] font-semibold leading-none tabular-nums " +
              (isLiked ? "text-[#ff4757]" : isLight ? "text-zinc-500" : "text-zinc-300")
            }
          >
            {redCountDesc}
          </span>
        )}
      </span>
    </button>
  );
}
