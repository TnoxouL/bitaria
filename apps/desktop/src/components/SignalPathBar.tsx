import { useEffect, useRef, useState } from "react";
import { bitariaApi } from "../api";
import type {
  AuthSessionStatus,
  HostOperatingState,
  OutputRouteKind,
  PlayableItem,
  PlaybackPhase,
  SearchCategory,
  SignalPathSnapshot,
  SourceOriginTag,
} from "../types";
import {
  formatDurationMs,
  formatSampleRate,
  formatStreamBitDepthDetail,
  formatStreamPrecisionSummary,
} from "../utils/format";
import { CloseIcon, SearchIcon, SettingsIcon, SignalIcon, UserIcon } from "./Icons";

interface SignalPathBarProps {
  phase: PlaybackPhase;
  currentItem: PlayableItem | null;
  signalPath: SignalPathSnapshot;
  statusMessage: string | null;
  onDismissStatus: () => void;
  auth: AuthSessionStatus | null;
  searchKeywords: string;
  searchCategory: SearchCategory;
  onSearchKeywordsChange: (keywords: string) => void;
  onSearchCategoryChange: (category: SearchCategory) => void;
  onSearchSubmit: () => void;
  onOpenSettings: () => void;
}

function formatRouteInfo(route: OutputRouteKind): {
  shortText: string;
  detailText: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (route.kind) {
    case "external_host_bit_perfect":
      return {
        shortText: "原码直通",
        detailText: "外部独占宿主 Bit-Perfect 直通（零重采样）",
        dotClass: "bg-emerald-400",
        badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      };
    case "external_host_rate_adapted":
      return {
        shortText: route.integer_divisor ? "整数倍降采样" : "非整数倍重采样",
        detailText: route.integer_divisor
          ? "宿主硬件采样率适配（整数倍抽取降采样）"
          : "宿主硬件采样率适配（非整数倍高精度重采样）",
        dotClass: "bg-amber-400",
        badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      };
    case "windows_shared_fallback":
      return {
        shortText: "系统共享回退",
        detailText: "系统混音器共享输出（非独占直通）",
        dotClass: "bg-zinc-400",
        badgeClass: "border-zinc-700 bg-zinc-800/80 text-zinc-300",
      };
  }
}

function formatHostState(state: HostOperatingState): string {
  switch (state) {
    case "silent_bypass_bit_perfect":
      return "宿主静默直通 (Bit-Perfect)";
    case "soft_limited_mixing":
      return "宿主软限幅混音";
    case "focus_exclusive":
      return "宿主专注独占";
    case "gaming_bypass":
      return "宿主游戏直通中";
    case "offline_shared_fallback":
      return "宿主离线 / 共享回退";
  }
}

function formatOriginInfo(
  tag: SourceOriginTag,
  currentItem: PlayableItem | null,
): { title: string; subtitle: string; badgeClass: string } {
  if (currentItem?.source_type === "local_file") {
    return {
      title: "本地无损 / 容器文件",
      subtitle: currentItem.path,
      badgeClass: "border-teal-500/30 bg-teal-500/10 text-teal-300",
    };
  }
  switch (tag.kind) {
    case "official_original":
      return {
        title: "原厂直出音源",
        subtitle: "官方流媒体原始母带 / 音轨",
        badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
      };
    case "free_trial_preview": {
      const startSec = Math.round(tag.start_ms / 1000);
      const endSec = Math.round(tag.end_ms / 1000);
      return {
        title: `试听片段 (${startSec}s - ${endSec}s)`,
        subtitle: "版权受限，当前仅返回试听切片",
        badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
      };
    }
    case "unblocked_third_party_replacement":
      return {
        title: "第三方替换音源",
        subtitle: "已启用灰歌替换路由",
        badgeClass: "border-purple-500/30 bg-purple-500/10 text-purple-300",
      };
  }
}

function formatPhaseText(phase: PlaybackPhase): { label: string; tone: string } {
  switch (phase.state) {
    case "idle":
      return { label: "空闲", tone: "text-zinc-400" };
    case "loading":
      return { label: "缓冲加载", tone: "text-sky-400" };
    case "playing":
      return { label: "正在播放", tone: "text-emerald-400" };
    case "paused":
      return { label: "暂停保频", tone: "text-amber-400" };
    case "stopped":
      return { label: "已停止", tone: "text-zinc-400" };
    case "failed":
      return { label: `异常: ${phase.message}`, tone: "text-rose-400" };
  }
}

export function SignalPathBar({
  phase,
  currentItem,
  signalPath,
  statusMessage,
  onDismissStatus,
  auth,
  searchKeywords,
  searchCategory,
  onSearchKeywordsChange,
  onSearchCategoryChange,
  onSearchSubmit,
  onOpenSettings,
}: SignalPathBarProps) {
  const [popoverOpen, setPopoverOpen] = useState<boolean>(false);
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void bitariaApi
      .windowIsMaximized()
      .then(setIsMaximized)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!popoverOpen) {
      return;
    }
    function handlePointerDown(ev: MouseEvent) {
      if (popoverRef.current !== null && !popoverRef.current.contains(ev.target as Node)) {
        setPopoverOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [popoverOpen]);

  const fmt = signalPath.authoritative_format;
  const routeInfo = formatRouteInfo(signalPath.output_route);
  const originInfo = formatOriginInfo(signalPath.source_origin, currentItem);
  const phaseInfo = formatPhaseText(phase);

  const summarySpec =
    fmt !== null
      ? formatStreamPrecisionSummary(fmt.sample_rate_hz, fmt.valid_bits, fmt.codec_name)
      : routeInfo.shortText;

  return (
    <header
      data-tauri-drag-region
      onMouseDown={(e) => {
        if (
          e.button === 0 &&
          (e.target as HTMLElement).closest("button, input, select, a") === null
        ) {
          void bitariaApi.windowStartDragging("main");
        }
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, select, a") === null) {
          void bitariaApi.windowToggleMaximize().then(setIsMaximized).catch(() => {});
        }
      }}
      className={
        "relative z-20 flex h-14 shrink-0 select-none items-center justify-between gap-3 " +
        "border-b border-white/8 bg-zinc-950/95 pl-4 pr-2"
      }
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2 pr-1">
          <div
            className={
              "flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 " +
              "text-sky-400 ring-1 ring-sky-400/30"
            }
          >
            <SignalIcon size={15} />
          </div>
          <div className="leading-none">
            <div className="text-sm font-semibold tracking-tight text-zinc-100">BitAria</div>
            <div className="mt-0.5 text-[10px] tracking-wider text-zinc-500">HI-RES WORKSTATION</div>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className={
            "flex w-full max-w-md items-center overflow-hidden rounded-lg " +
            "border border-white/10 bg-[#111114] focus-within:border-sky-500/50"
          }
        >
          <select
            value={searchCategory}
            onChange={(e) => onSearchCategoryChange(e.target.value as SearchCategory)}
            className="border-r border-white/10 bg-transparent px-2.5 py-1.5 text-xs text-zinc-300 outline-none"
          >
            <option value="track" className="bg-zinc-900">
              单曲
            </option>
            <option value="playlist" className="bg-zinc-900">
              歌单
            </option>
            <option value="album" className="bg-zinc-900">
              专辑
            </option>
            <option value="artist" className="bg-zinc-900">
              歌手
            </option>
            <option value="podcast" className="bg-zinc-900">
              播客
            </option>
          </select>
          <div className="relative flex min-w-0 flex-1 items-center">
            <SearchIcon size={14} className="ml-2.5 shrink-0 text-zinc-500" />
            <input
              type="text"
              value={searchKeywords}
              onChange={(e) => onSearchKeywordsChange(e.target.value)}
              placeholder="搜索曲目、专辑、艺人或歌单..."
              className={
                "w-full bg-transparent px-2 py-1.5 text-xs text-zinc-100 " +
                "placeholder-zinc-500 outline-none"
              }
            />
          </div>
          <button
            type="submit"
            className={
              "shrink-0 px-3 py-1.5 text-xs font-medium text-sky-400 " +
              "transition hover:bg-white/5 hover:text-sky-300"
            }
          >
            搜索
          </button>
        </form>

        {statusMessage !== null && (
          <div
            className={
              "flex max-w-sm items-center gap-1.5 rounded-full border " +
              "border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200"
            }
          >
            <span className="truncate">{statusMessage}</span>
            <button
              type="button"
              onClick={onDismissStatus}
              title="关闭提示"
              className="shrink-0 text-amber-300/80 hover:text-amber-100"
            >
              <CloseIcon size={12} />
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div ref={popoverRef} className="relative">
          <button
            type="button"
            onClick={() => setPopoverOpen((prev) => !prev)}
            className={
              `flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ` +
              `transition ${routeInfo.badgeClass} hover:brightness-110`
            }
          >
            <span className={`h-2 w-2 rounded-full ${routeInfo.dotClass}`} />
            <span className="font-medium">信号路径</span>
            <span className="tabular-nums font-mono text-[11px] opacity-90">{summarySpec}</span>
          </button>

          {popoverOpen && (
            <div className="surface-card absolute right-0 top-11 z-50 w-96 rounded-xl p-4 shadow-2xl shadow-black/80">
              <div className="mb-3 flex items-center justify-between border-b border-white/8 pb-2.5">
                <div className="flex items-center gap-2">
                  <SignalIcon size={15} className="text-sky-400" />
                  <span className="text-xs font-semibold text-zinc-100">端到端音频信号路径</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className={phaseInfo.tone}>{phaseInfo.label}</span>
                  <span className="tabular-nums font-mono text-zinc-500">
                    #{signalPath.stream_generation}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="rounded-lg border border-white/8 bg-zinc-900/70 p-2.5">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                    <span>1 · 音源来源</span>
                    <span>档位: {signalPath.requested_quality ?? "local"}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-100">{originInfo.title}</span>
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] ${originInfo.badgeClass}`}>
                      {currentItem?.source_type === "local_file" ? "LOCAL" : "STREAM"}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">{originInfo.subtitle}</div>
                </div>

                <div className="rounded-lg border border-white/8 bg-zinc-900/70 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    2 · 解码权威流格式
                  </div>
                  {fmt !== null ? (
                    <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 tabular-nums text-[11px]">
                      <div className="text-zinc-400">
                        编码格式: <span className="font-mono text-zinc-100">{fmt.codec_name}</span>
                      </div>
                      <div className="text-zinc-400">
                        采样率:{" "}
                        <span className="font-mono text-sky-300">
                          {formatSampleRate(fmt.sample_rate_hz)}
                        </span>
                      </div>
                      <div className="text-zinc-400">
                        有效位深:{" "}
                        <span className="font-mono text-zinc-100">
                          {formatStreamBitDepthDetail(fmt.valid_bits, fmt.bit_depth, fmt.codec_name)}
                        </span>
                      </div>
                      <div className="text-zinc-400">
                        声道 / 时长:{" "}
                        <span className="font-mono text-zinc-100">
                          {fmt.channels}ch · {formatDurationMs(fmt.duration_ms)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-zinc-500">暂无活动解码流</div>
                  )}
                </div>

                <div className="rounded-lg border border-white/8 bg-zinc-900/70 p-2.5">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                    <span>3 · 宿主与硬件实测</span>
                    <span
                      className={
                        signalPath.external_host_connected ? "text-emerald-400" : "text-zinc-500"
                      }
                    >
                      {signalPath.external_host_connected ? "外部宿主已连接" : "宿主未接管"}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-zinc-200">{formatHostState(signalPath.host_state)}</span>
                    <span className="tabular-nums font-mono text-zinc-300">
                      硬件: {formatSampleRate(signalPath.hardware_sample_rate_hz)}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-white/8 bg-zinc-900/70 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                    4 · 输出路由判定
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${routeInfo.dotClass}`} />
                    <span className="font-medium text-zinc-100">{routeInfo.shortText}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{routeInfo.detailText}</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className={
            "flex items-center gap-2 rounded-lg border border-white/8 bg-[#111114] " +
            "px-2.5 py-1.5 text-xs text-zinc-200 transition hover:border-white/20 " +
            "hover:bg-zinc-900"
          }
        >
          {auth?.logged_in && auth.avatar_url ? (
            <img src={auth.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <UserIcon size={14} className="text-zinc-400" />
          )}
          <span className="max-w-28 truncate">
            {auth?.logged_in ? (auth.nickname ?? `UID ${auth.user_id}`) : "未登录"}
          </span>
          {auth?.logged_in && auth.vip_type !== null && auth.vip_type > 0 && (
            <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold text-amber-300">
              VIP
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="应用设置"
          className={
            "flex h-8 w-8 items-center justify-center rounded-lg border " +
            "border-white/8 bg-[#111114] text-zinc-400 transition " +
            "hover:border-white/20 hover:text-zinc-100"
          }
        >
          <SettingsIcon size={15} />
        </button>

        <div className="ml-1 flex items-center gap-0.5 border-l border-white/10 pl-2">
          <button
            type="button"
            title="最小化"
            onClick={() => void bitariaApi.windowMinimize()}
            className={
              "flex h-8 w-9 items-center justify-center rounded-md text-zinc-400 " +
              "transition hover:bg-white/10 hover:text-zinc-100"
            }
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <path d="M2 6H10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            title={isMaximized ? "还原窗口" : "最大化"}
            onClick={() =>
              void bitariaApi
                .windowToggleMaximize()
                .then(setIsMaximized)
                .catch(() => {})
            }
            className={
              "flex h-8 w-9 items-center justify-center rounded-md text-zinc-400 " +
              "transition hover:bg-white/10 hover:text-zinc-100"
            }
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <rect
                x="2.2"
                y="2.2"
                width="7.6"
                height="7.6"
                rx="1"
                stroke="currentColor"
                strokeWidth="1.3"
              />
            </svg>
          </button>
          <button
            type="button"
            title="关闭"
            onClick={() => void bitariaApi.windowClose()}
            className={
              "flex h-8 w-9 items-center justify-center rounded-md text-zinc-400 " +
              "transition hover:bg-rose-600 hover:text-white"
            }
          >
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
              <path
                d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </header>
  );
}
