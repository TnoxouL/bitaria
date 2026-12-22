import { useEffect, useRef } from "react";
import type { FeaturePluginDefinition, FeaturePluginRuntimeProps } from "./sdk";

function PlaybackEnhancerRuntime({ ctx, settings, notify }: FeaturePluginRuntimeProps) {
  const autoSkipEnabled = settings.autoSkipEnabled !== false;
  const skipKeywordsRaw =
    typeof settings.skipKeywords === "string"
      ? settings.skipKeywords
      : "伴奏, 伴奏版, 纯伴奏, DJ版, 铃声版";
  const syncWindowTitle = settings.syncWindowTitle !== false;
  const notifyOnTrackChange = settings.notifyOnTrackChange === true;

  const lastTrackKeyRef = useRef<string | null>(null);
  const lastSkippedKeyRef = useRef<string | null>(null);

  const item = ctx.progress.current_item;
  const isPlaying = ctx.progress.phase.state === "playing";
  const trackKey =
    item === null
      ? null
      : item.source_type === "provider_track"
        ? `p:${item.track.id}`
        : `l:${item.path}`;
  const title =
    item === null
      ? ""
      : item.source_type === "provider_track"
        ? item.track.title
        : (item.title ?? item.path.split(/[\\/]/).pop() ?? "");
  const artist =
    item === null
      ? ""
      : item.source_type === "provider_track"
        ? item.track.artists.join(" / ")
        : "本地曲库";

  useEffect(() => {
    if (!syncWindowTitle) {
      document.title = "BitAria";
      return;
    }
    if (title !== "" && isPlaying) {
      document.title = artist ? `${title} - ${artist} | BitAria` : `${title} | BitAria`;
    } else {
      document.title = "BitAria";
    }
    return () => {
      document.title = "BitAria";
    };
  }, [syncWindowTitle, title, artist, isPlaying]);

  useEffect(() => {
    if (trackKey === null || title === "") return;
    if (lastTrackKeyRef.current === trackKey) return;
    lastTrackKeyRef.current = trackKey;

    if (autoSkipEnabled && ctx.queue.items.length > 1) {
      const keywords = skipKeywordsRaw
        .split(/[,，\n]/)
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length > 0);
      const lowerTitle = title.toLowerCase();
      const matched = keywords.find((kw) => lowerTitle.includes(kw));
      if (matched && lastSkippedKeyRef.current !== trackKey) {
        lastSkippedKeyRef.current = trackKey;
        notify(`听歌效率助手：命中关键词「${matched}」，已自动跳过《${title}》`);
        ctx.actions.next();
        return;
      }
    }

    if (notifyOnTrackChange && isPlaying) {
      const rate = ctx.progress.signal_path.authoritative_format?.sample_rate_hz ?? null;
      const rateTag = rate ? ` · ${(rate / 1000).toFixed(rate % 1000 === 0 ? 0 : 1)} kHz` : "";
      notify(`正在播放：${title} - ${artist}${rateTag}`);
    }
  }, [
    trackKey,
    title,
    artist,
    autoSkipEnabled,
    skipKeywordsRaw,
    notifyOnTrackChange,
    isPlaying,
    ctx.queue.items.length,
    ctx.progress.signal_path.authoritative_format?.sample_rate_hz,
    ctx.actions,
    notify,
  ]);

  return null;
}

export const BUILTIN_FEATURE_PLUGINS: FeaturePluginDefinition[] = [
  {
    id: "official.playback-enhancer",
    name: "听歌效率助手（官方功能插件）",
    author: "BitAria Official",
    version: "1.0.0",
    description:
      "参照 BetterNCM AutoSkip 等经典插件设计：支持按关键词自动跳过伴奏/DJ版本、动态同步窗口标题与切歌轻提示。",
    builtin: true,
    enabledByDefault: true,
    settingsSchema: [
      {
        key: "autoSkipEnabled",
        label: "自动跳过命中关键词的曲目",
        description: "切歌时若标题命中下方黑名单关键词（如伴奏/DJ版），自动跳过并弹出底部提示",
        kind: "toggle",
        defaultValue: true,
      },
      {
        key: "skipKeywords",
        label: "自动跳过关键词列表",
        description: "使用逗号分隔多个关键词，不区分大小写",
        placeholder: "伴奏, 伴奏版, 纯伴奏, DJ版, 铃声版",
        kind: "text",
        defaultValue: "伴奏, 伴奏版, 纯伴奏, DJ版, 铃声版",
      },
      {
        key: "syncWindowTitle",
        label: "播放时同步窗口标题",
        description: "在系统任务栏与窗口标题中实时显示当前播放的歌名与歌手",
        kind: "toggle",
        defaultValue: true,
      },
      {
        key: "notifyOnTrackChange",
        label: "切歌时弹出底部轻提示",
        description: "切换新曲目时在底部 Toast 展示曲名、歌手与音频采样率",
        kind: "toggle",
        defaultValue: false,
      },
    ],
    runtimeComponent: PlaybackEnhancerRuntime,
  },
];
