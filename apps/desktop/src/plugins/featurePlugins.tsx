import { useEffect, useRef } from "react";
import { bitariaApi } from "../api";
import { DspConfigPanel } from "../ui/dsp/DspConfigPanel";
import { ProviderAuthConfigPanel } from "../ui/ProviderAuthConfigPanel";
import { SourceManagerConfigPanel } from "../ui/SourceManagerConfigPanel";
import { writeSourceManagerPrefs } from "../utils/providerBadges";
import type {
  FeaturePluginDefinition,
  FeaturePluginRuntimeProps,
  PluginCustomConfigProps,
} from "./sdk";

function NeteaseProviderRuntime() {
  useEffect(() => {
    void bitariaApi
      .setNeteaseProviderEnabled(true)
      .then(() => window.dispatchEvent(new CustomEvent("bitaria:providers-changed")))
      .catch(() => {});
    return () => {
      void bitariaApi
        .setNeteaseProviderEnabled(false)
        .then(() => window.dispatchEvent(new CustomEvent("bitaria:providers-changed")))
        .catch(() => {});
    };
  }, []);
  return null;
}

function NeteaseProviderConfigPanel({ onNotice }: PluginCustomConfigProps) {
  return (
    <ProviderAuthConfigPanel
      providerId="netease"
      providerLabel="网易云音乐"
      scanHint="请使用网易云音乐 App 扫描二维码"
      cookiePlaceholder="MUSIC_U=..."
      onNotice={onNotice}
    />
  );
}

function QqMusicProviderRuntime() {
  useEffect(() => {
    void bitariaApi
      .setQqProviderEnabled(true)
      .then(() => window.dispatchEvent(new CustomEvent("bitaria:providers-changed")))
      .catch(() => {});
    return () => {
      void bitariaApi
        .setQqProviderEnabled(false)
        .then(() => window.dispatchEvent(new CustomEvent("bitaria:providers-changed")))
        .catch(() => {});
    };
  }, []);
  return null;
}

function QqMusicProviderConfigPanel({ onNotice }: PluginCustomConfigProps) {
  return (
    <ProviderAuthConfigPanel
      providerId="qqmusic"
      providerLabel="QQ 音乐"
      scanHint="请使用手机 QQ 扫描二维码授权登录"
      cookiePlaceholder="uin=...; qm_keyst=..."
      onNotice={onNotice}
    />
  );
}

function SourceManagerRuntime({ settings }: FeaturePluginRuntimeProps) {
  const showSupplementBadge = settings.showSupplementBadge !== false;
  const enableDedupHook = settings.enableDedupHook !== false;
  const enableQualityFirstHook = settings.enableQualityFirstHook !== false;
  const enableFallbackHook = settings.enableFallbackHook !== false;

  useEffect(() => {
    writeSourceManagerPrefs({
      showSupplementBadge,
      enableDedupHook,
      enableQualityFirstHook,
      enableFallbackHook,
    });
  }, [showSupplementBadge, enableDedupHook, enableQualityFirstHook, enableFallbackHook]);

  return null;
}

function SourceManagerPluginConfig({ onNotice }: PluginCustomConfigProps) {
  return <SourceManagerConfigPanel onNotice={onNotice} />;
}

function DspEngineRuntime() {
  useEffect(() => {
    return () => {
      void bitariaApi
        .getDspConfig()
        .then((cfg) => {
          if (cfg.enabled) {
            return bitariaApi.setDspConfig({ ...cfg, enabled: false });
          }
          return cfg;
        })
        .catch(() => {});
    };
  }, []);
  return null;
}

function DspPluginConfig({ onNotice }: PluginCustomConfigProps) {
  return <DspConfigPanel onNotice={onNotice} />;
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
    id: "official.provider-netease",
    name: "网易云音乐（内置官方音源）",
    author: "BitAria Official",
    version: "1.0.0",
    description:
      "内置官方网易云音乐音源插件：提供扫码登录、无损与母带音质解析、歌单、逐字歌词与云盘；停用后即卸载网易云音源。",
    category: "provider",
    builtin: true,
    enabledByDefault: true,
    configComponent: NeteaseProviderConfigPanel,
    runtimeComponent: NeteaseProviderRuntime,
  },
  {
    id: "official.provider-qqmusic",
    name: "QQ 音乐（官方 JS 音源插件）",
    author: "BitAria Official",
    version: "1.1.0",
    description:
      "运行在第三层（L3）JS 沙箱的官方 QQ 音乐音源插件：支持手机 QQ 扫码登录、多源搜索聚合、直链解析与同步歌词。",
    category: "provider",
    builtin: true,
    enabledByDefault: true,
    configComponent: QqMusicProviderConfigPanel,
    runtimeComponent: QqMusicProviderRuntime,
  },
  {
    id: "official.source-manager",
    name: "音源管理（官方编排插件）",
    author: "BitAria Official",
    version: "1.1.0",
    description:
      "动态编排已启用的音源插件主次关系、补充源轻标显示，以及跨平台去重、音质优选与灰歌换源钩子；停用全部音源插件即退化为纯本地播放器。",
    category: "feature",
    builtin: true,
    enabledByDefault: true,
    configComponent: SourceManagerPluginConfig,
    settingsSchema: [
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
  {
    id: "official.dsp-engine",
    name: "64 位发烧级 DSP 音效引擎（官方功能插件）",
    author: "BitAria Official",
    version: "1.0.0",
    description:
      "纯 Rust 64 位双精度浮点 DSP 管线：支持 10 段参数均衡器（PEQ）与交互式频响曲线、AutoEQ 耳机曲线导入、BS2B 耳机声场交叉馈送、防削波限幅与 TPDF 抖动；关闭时零修改位精确直通。",
    category: "feature",
    builtin: true,
    enabledByDefault: true,
    configComponent: DspPluginConfig,
    runtimeComponent: DspEngineRuntime,
  },
  {
    id: "official.playback-enhancer",
    name: "听歌效率助手（官方功能插件）",
    author: "BitAria Official",
    version: "1.0.0",
    description:
      "参照 BetterNCM AutoSkip 等经典插件设计：支持按关键词自动跳过伴奏/DJ版本、动态同步窗口标题与切歌轻提示。",
    category: "feature",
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
