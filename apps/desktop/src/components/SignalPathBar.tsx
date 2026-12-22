import type {
  HostOperatingState,
  OutputRouteKind,
  PlaybackPhase,
  SignalPathSnapshot,
  SourceOriginTag,
} from "../types";

interface SignalPathBarProps {
  phase: PlaybackPhase;
  signalPath: SignalPathSnapshot;
  statusMessage: string | null;
}

function formatRate(rateHz: number | null): string {
  if (rateHz === null) {
    return "--";
  }
  const khz = rateHz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

function formatRouteLabel(route: OutputRouteKind): { text: string; tone: string } {
  switch (route.kind) {
    case "external_host_bit_perfect":
      return { text: "原码直通 (Bit-Perfect)", tone: "bg-emerald-900/60 text-emerald-300" };
    case "external_host_rate_adapted":
      return {
        text: route.integer_divisor ? "宿主整数倍降采样" : "宿主非整数倍重采样",
        tone: "bg-amber-900/60 text-amber-300",
      };
    case "windows_shared_fallback":
      return { text: "系统共享回退", tone: "bg-zinc-800 text-zinc-300" };
  }
}

function formatHostState(state: HostOperatingState): string {
  switch (state) {
    case "silent_bypass_bit_perfect":
      return "宿主静默直通";
    case "soft_limited_mixing":
      return "宿主软限幅混音";
    case "focus_exclusive":
      return "宿主专注独占";
    case "gaming_bypass":
      return "宿主游戏直通中";
    case "offline_shared_fallback":
      return "宿主离线";
  }
}

function formatOriginTag(tag: SourceOriginTag): { text: string; tone: string } {
  switch (tag.kind) {
    case "official_original":
      return { text: "原厂音源", tone: "bg-sky-900/50 text-sky-300" };
    case "free_trial_preview": {
      const startSec = Math.round(tag.start_ms / 1000);
      const endSec = Math.round(tag.end_ms / 1000);
      return {
        text: `试听片段 (${startSec}s-${endSec}s)`,
        tone: "bg-amber-900/60 text-amber-300",
      };
    }
    case "unblocked_third_party_replacement":
      return { text: "第三方替换音源", tone: "bg-purple-900/60 text-purple-300" };
  }
}

function formatPhase(phase: PlaybackPhase): string {
  switch (phase.state) {
    case "idle":
      return "空闲";
    case "loading":
      return "加载中";
    case "playing":
      return "播放中";
    case "paused":
      return "已暂停(保频)";
    case "stopped":
      return "已停止";
    case "failed":
      return `失败: ${phase.message}`;
  }
}

export function SignalPathBar({ phase, signalPath, statusMessage }: SignalPathBarProps) {
  const fmt = signalPath.authoritative_format;
  const routeBadge = formatRouteLabel(signalPath.output_route);
  const originBadge = formatOriginTag(signalPath.source_origin);

  return (
    <header className="border-b border-zinc-800 bg-zinc-900/90 px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-zinc-100">BitAria</span>
          <span className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-300">
            {formatPhase(phase)}
          </span>
          <span className={`rounded px-2 py-0.5 ${originBadge.tone}`}>{originBadge.text}</span>
          <span className={`rounded px-2 py-0.5 ${routeBadge.tone}`}>{routeBadge.text}</span>
          <span className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-300">
            {formatHostState(signalPath.host_state)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-zinc-300">
          <span>档位: {signalPath.requested_quality ?? "local"}</span>
          <span>
            流权威:{" "}
            {fmt !== null
              ? `${formatRate(fmt.sample_rate_hz)} / ${fmt.valid_bits}bit / ${fmt.channels}ch ${fmt.codec_name}`
              : "--"}
          </span>
          <span>硬件: {formatRate(signalPath.hardware_sample_rate_hz)}</span>
          <span>代次: #{signalPath.stream_generation}</span>
        </div>
      </div>

      {statusMessage !== null && (
        <div className="mt-1.5 truncate text-amber-300">{statusMessage}</div>
      )}
    </header>
  );
}
