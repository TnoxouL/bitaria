import { useEffect, useRef } from "react";
import { writeSourceManagerPrefs } from "../utils/providerBadges";
import type { FeaturePluginDefinition, FeaturePluginRuntimeProps } from "./sdk";

function SourceManagerRuntime({ settings }: FeaturePluginRuntimeProps) {
  const primaryProvider =
    typeof settings.primaryProvider === "string" ? settings.primaryProvider : "netease";
  const showSupplementBadge = settings.showSupplementBadge !== false;
  const enableDedupHook = settings.enableDedupHook !== false;
  const enableQualityFirstHook = settings.enableQualityFirstHook !== false;
  const enableFallbackHook = settings.enableFallbackHook !== false;

  useEffect(() => {
    writeSourceManagerPrefs({
      primaryProvider,
      showSupplementBadge,
      enableDedupHook,
      enableQualityFirstHook,
      enableFallbackHook,
    });
  }, [
    primaryProvider,
    showSupplementBadge,
    enableDedupHook,
    enableQualityFirstHook,
    enableFallbackHook,
  ]);

  return null;
}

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
  {
    id: "official.source-manager",
    name: "音源管理（官方功能插件）",
    author: "BitAria Official",
    version: "1.0.0",
    description:
      "配置主音源与补充音源主次关系、补充源 10px 轻标显示（Variant E），以及跨平台去重、音质优选与灰歌换源钩子管线。",
    builtin: true,
    enabledByDefault: true,
    settingsSchema: [
      {
        key: "primaryProvider",
        label: "主音源提供方",
        description: "决定首页推荐、私人漫游与默认主曲库；其余已启用音源静默作为补充源",
        kind: "select",
        options: [
          { value: "netease", label: "网易云音乐（默认）" },
          { value: "local", label: "本地无损曲库" },
          { value: "subsonic", label: "Navidrome / OpenSubsonic" },
        ],
        defaultValue: "netease",
      },
      {
        key: "showSupplementBadge",
        label: "仅对补充源曲目展示极淡轻标",
        description: "保持主界面极简观感：主音源曲目零标记，仅补充源曲目在标题旁展示 10px 轻标",
        kind: "toggle",
        defaultValue: true,
      },
      {
        key: "enableDedupHook",
        label: "启用跨源去重折叠钩子（onSearchResults / onPlaylistTracks）",
        description: "将多平台同曲折叠为单行并保留全部备选版本于右键菜单",
        kind: "toggle",
        defaultValue: true,
      },
      {
        key: "enableQualityFirstHook",
        label: "启用播前音质优选钩子（onBeforePlayResolve）",
        description: "同一首歌存在更高采样率本地或无损版本时自动优先选用",
        kind: "toggle",
        defaultValue: true,
      },
      {
        key: "enableFallbackHook",
        label: "启用灰歌/失败按需换源钩子（onPlayFallback）",
        description: "主音源无版权或直链失效时自动尝试从补充音源续播",
        kind: "toggle",
        defaultValue: true,
      },
    ],
    runtimeComponent: SourceManagerRuntime,
  },
];
