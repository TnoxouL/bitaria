import { useEffect, useRef, useState } from "react";
import { Heart, SkipBack, SkipForward } from "lucide-react";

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
  const activeCls = isLight
    ? "bg-zinc-900 text-white shadow-sm"
    : accent === "amber"
      ? "bg-amber-200/25 text-amber-100 shadow-sm"
      : "bg-white/20 text-white shadow-sm";
  const idleCls = isLight
    ? "text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-950"
    : "text-zinc-300 hover:bg-white/[0.08] hover:text-white";
  const shellCls = isLight
    ? "bg-black/[0.05] ring-1 ring-black/[0.06]"
    : "bg-white/[0.07] ring-1 ring-white/[0.08]";
  const dividerCls = isLight ? "bg-black/[0.10]" : "bg-white/[0.12]";

  return (
    <div
      className={
        `inline-flex h-8 items-center rounded-full p-0.5 backdrop-blur-md ` +
        `transition-colors duration-200 ${shellCls}`
      }
      role="group"
      aria-label="翻译与音译开关"
    >
      <button
        type="button"
        onClick={onToggleTranslation}
        className={
          `ba-btn flex h-7 cursor-pointer items-center justify-center rounded-full ` +
          `px-2.5 text-[11px] font-medium ${showTranslation ? activeCls : idleCls}`
        }
        title={showTranslation ? "隐藏双语翻译" : "显示双语翻译"}
        aria-pressed={showTranslation}
      >
        译
      </button>
      <span
        className={`mx-0.5 h-3 w-px transition-opacity duration-200 ${dividerCls} ${
          showTranslation || showRomanization ? "opacity-0" : "opacity-100"
        }`}
      />
      <button
        type="button"
        onClick={onToggleRomanization}
        className={
          `ba-btn flex h-7 cursor-pointer items-center justify-center rounded-full ` +
          `px-2.5 text-[11px] font-medium ${showRomanization ? activeCls : idleCls}`
        }
        title={showRomanization ? "隐藏音译歌词" : "显示音译歌词"}
        aria-pressed={showRomanization}
      >
        音
      </button>
    </div>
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
  const iconDim = size === "lg" ? "h-6 w-6" : "h-5 w-5";

  const surface =
    variant === "editorial"
      ? isLight
        ? "bg-zinc-900 text-white shadow-[0_10px_28px_-6px_rgba(24,24,27,0.42)] hover:bg-zinc-800"
        : "bg-amber-200 text-stone-950 shadow-[0_10px_28px_-6px_rgba(253,230,138,0.35)] hover:bg-amber-100"
      : isLight
        ? "bg-zinc-900 text-white shadow-[0_8px_22px_-6px_rgba(24,24,27,0.38)] hover:bg-zinc-800"
        : "bg-white text-zinc-950 shadow-[0_8px_22px_-6px_rgba(255,255,255,0.22)] hover:bg-zinc-100";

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
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        className={`${iconDim} ba-play-morph-svg`}
        aria-hidden="true"
      >
        <path className="ba-morph-left" />
        <path className="ba-morph-right" />
      </svg>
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

  const dim = size === "md" ? "h-9 w-9" : "h-7 w-7";
  const iconSize = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  const tone = isLiked
    ? isLight
      ? "text-rose-500 hover:bg-rose-500/10"
      : "text-rose-400 hover:bg-rose-500/15"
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
      <Heart
        className={`${iconSize} ${popping ? "ba-heart-pop" : ""}`}
        fill={isLiked ? "currentColor" : "none"}
      />
    </button>
  );
}
