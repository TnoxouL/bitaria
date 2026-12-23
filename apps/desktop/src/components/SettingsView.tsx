import { useEffect, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { bitariaApi } from "../api";
import { useI18n, type UiLanguagePref } from "../i18n";
import { PluginSettingsSection } from "../skins/PluginSettingsSection";
import { AboutCreditsSection } from "../ui/AboutCreditsSection";
import { DownloadDirSection } from "../ui/DownloadDirSection";
import type {
  AudioQualityTier,
  AuthSessionStatus,
  DesktopLyricsState,
  PlaybackSettings,
  StoragePathsInfo,
} from "../types";
import {
  SHORTCUT_DEFINITIONS,
  eventToShortcutCombo,
  formatShortcutLabel,
  useShortcutMap,
  type ShortcutActionId,
} from "../utils/shortcutsStore";
import { cancelSleepTimer, startSleepTimer, useSleepTimer } from "../utils/useAppPreferences";
import { AuthPanel } from "./AuthPanel";
import { AudioAssociationCard } from "./settings/AudioAssociationCard";
import { FolderIcon, PlusIcon, RefreshIcon, TrashIcon } from "./Icons";
import { CustomRadioGroup, CustomSelect, CustomToggle } from "./UiControls";

interface SettingsViewProps {
  settings: PlaybackSettings;
  auth: AuthSessionStatus | null;
  localBusy: boolean;
  onQualityChange: (tier: AudioQualityTier) => void;
  onShowAiQualitiesChange: (enabled: boolean) => void;
  onScrobbleChange: (enabled: boolean) => void;
  onCloseToTrayChange: (enabled: boolean) => void;
  onGlobalMediaKeysChange: (enabled: boolean) => void;
  onAddLocalFolder: (path: string) => Promise<void>;
  onRemoveLocalFolder: (path: string) => Promise<void>;
  onScanLocalLibrary: () => Promise<void>;
  onAuthUpdated: (status: AuthSessionStatus) => void;
  onNotice: (msg: string) => void;
}

type SettingsSection =
  | "general"
  | "system"
  | "playback"
  | "shortcuts"
  | "audio_cache"
  | "lyrics"
  | "plugins"
  | "about";

const SECTIONS: Array<{ id: SettingsSection; label: string }> = [
  { id: "general", label: "账号与常规" },
  { id: "system", label: "系统" },
  { id: "playback", label: "播放" },
  { id: "shortcuts", label: "快捷键" },
  { id: "audio_cache", label: "音质与缓存" },
  { id: "lyrics", label: "桌面歌词" },
  { id: "plugins", label: "插件与商店" },
  { id: "about", label: "关于" },
];

const QUALITY_OPTIONS: Array<{
  value: AudioQualityTier;
  label: string;
  badge?: "VIP" | "SVIP";
  isAi: boolean;
}> = [
  { value: "standard", label: "标准音质", isAi: false },
  { value: "higher", label: "较高音质", isAi: false },
  { value: "exhigh", label: "极高 (HQ 320k)", isAi: false },
  { value: "lossless", label: "无损 (SQ 16-bit)", badge: "VIP", isAi: false },
  { value: "hires", label: "高解析度无损 (Hi-Res)", badge: "VIP", isAi: false },
  { value: "jyeffect", label: "高清臻音 [AI]", badge: "VIP", isAi: true },
  { value: "sky", label: "沉浸环绕声 [AI]", badge: "SVIP", isAi: true },
  { value: "vivid", label: "臻音全景声 [AI]", badge: "SVIP", isAi: true },
  { value: "dolby", label: "杜比全景声 [AI]", badge: "SVIP", isAi: true },
  { value: "jymaster", label: "超清母带 [AI]", badge: "SVIP", isAi: true },
];

const FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "系统默认字体", value: "" },
  { label: "微软雅黑 (Microsoft YaHei)", value: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif' },
  { label: "苹方 / 思源黑体", value: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif' },
  { label: "现代几何无衬线 (Inter)", value: '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatCountdown(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function SettingsView({
  settings,
  auth,
  localBusy,
  onQualityChange,
  onShowAiQualitiesChange,
  onScrobbleChange,
  onCloseToTrayChange,
  onGlobalMediaKeysChange,
  onAddLocalFolder,
  onRemoveLocalFolder,
  onScanLocalLibrary,
  onAuthUpdated,
  onNotice,
}: SettingsViewProps) {
  const { pref: langPref, setPref: setLangPref, t } = useI18n();
  const [section, setSection] = useState<SettingsSection>("general");
  const [folderInput, setFolderInput] = useState<string>("");
  const [storageInfo, setStorageInfo] = useState<StoragePathsInfo | null>(null);
  const [clearingCache, setClearingCache] = useState<boolean>(false);
  const [lyricsState, setLyricsState] = useState<DesktopLyricsState>({ visible: false, locked: false });
  const [timerHours, setTimerHours] = useState<number>(0);
  const [timerMinutes, setTimerMinutes] = useState<number>(30);
  const [timerAction, setTimerAction] = useState<"pause" | "quit">("pause");
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [shortcutMap, updateShortcut, resetShortcuts] = useShortcutMap();
  const sleepTimer = useSleepTimer();

  useEffect(() => {
    if (recordingId === null) {
      delete document.body.dataset.baRecordingShortcut;
      return undefined;
    }
    document.body.dataset.baRecordingShortcut = "1";
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingId(null);
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (combo) {
        updateShortcut(recordingId, combo);
        setRecordingId(null);
        onNotice(`已更新快捷键为 ${formatShortcutLabel(combo)}`);
      }
    };
    const onMouseDown = () => setRecordingId(null);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      delete document.body.dataset.baRecordingShortcut;
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [recordingId, updateShortcut, onNotice]);

  useEffect(() => {
    void bitariaApi.getStorageInfo().then(setStorageInfo).catch(() => {});
    void bitariaApi.getDesktopLyricsState().then(setLyricsState).catch(() => {});
  }, [section]);

  function updateGeneral(patch: Parameters<typeof bitariaApi.updateGeneralSettings>[0]) {
    void bitariaApi
      .updateGeneralSettings(patch)
      .catch((err: unknown) => onNotice(`保存设置失败: ${String(err)}`));
  }

  async function handlePickFolder() {
    try {
      const picked = await bitariaApi.pickLocalFolder();
      if (picked !== null && picked.trim() !== "") {
        await onAddLocalFolder(picked);
      } else {
        onNotice("未选择系统目录，可在输入框中手动填入文件夹路径");
      }
    } catch (err: unknown) {
      onNotice(`选择文件夹失败: ${String(err)}`);
    }
  }

  async function handleClearCache() {
    setClearingCache(true);
    try {
      const updated = await bitariaApi.clearAudioCache();
      setStorageInfo(updated);
      onNotice("音频流缓存已清空");
    } catch (err: unknown) {
      onNotice(`清除缓存失败: ${String(err)}`);
    } finally {
      setClearingCache(false);
    }
  }

  function renderToggleRow(
    title: string,
    description: string,
    checked: boolean,
    onChange: (next: boolean) => void,
  ) {
    return (
      <div
        className={
          "flex items-center justify-between gap-4 rounded-xl " +
          "border border-white/6 bg-zinc-900/45 px-4 py-3"
        }
      >
        <div>
          <div className="text-xs font-medium text-zinc-100">{title}</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">{description}</div>
        </div>
        <CustomToggle checked={checked} onChange={onChange} />
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
            SETTINGS &amp; PLUGINS
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">{t.settings.title}</h1>
        </div>

        <nav className="flex flex-wrap items-center gap-1 border-b border-white/8 pb-2">
          {SECTIONS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`ba-btn relative rounded-full px-4 py-1.5 text-xs font-medium ${
                  active
                    ? "bg-white/14 text-white"
                    : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                }`}
              >
                {t.settings.sections[tab.id]}
              </button>
            );
          })}
        </nav>

        {section === "general" && (
          <div className="space-y-5">
            <AuthPanel auth={auth} onAuthUpdated={onAuthUpdated} onNotice={onNotice} />
            <section className="surface-card space-y-3 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-zinc-100">{t.settings.generalCardTitle}</h3>
              <div
                className={
                  "flex flex-wrap items-center justify-between gap-4 rounded-xl " +
                  "border border-white/6 bg-zinc-900/45 px-4 py-3"
                }
              >
                <div>
                  <div className="text-xs font-medium text-zinc-100">{t.settings.languageTitle}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{t.settings.languageDesc}</div>
                </div>
                <CustomSelect
                  value={langPref}
                  options={[
                    { value: "auto", label: t.settings.languageAuto },
                    { value: "zh-CN", label: t.settings.languageZh },
                    { value: "en-US", label: t.settings.languageEn },
                  ]}
                  onChange={(val) => setLangPref(val as UiLanguagePref)}
                />
              </div>
              <div
                className={
                  "flex flex-wrap items-center justify-between gap-4 rounded-xl " +
                  "border border-white/6 bg-zinc-900/45 px-4 py-3"
                }
              >
                <div>
                  <div className="text-xs font-medium text-zinc-100">{t.settings.fontTitle}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{t.settings.fontDesc}</div>
                </div>
                <CustomSelect
                  value={settings.ui_font_family}
                  options={FONT_OPTIONS}
                  onChange={(val) => updateGeneral({ uiFontFamily: val })}
                />
              </div>
              {renderToggleRow(
                t.settings.reduceMotionTitle,
                t.settings.reduceMotionDesc,
                settings.reduce_motion,
                (v) => updateGeneral({ reduceMotion: v }),
              )}
            </section>
          </div>
        )}

        {section === "system" && (
          <div className="space-y-5">
            <section className="surface-card space-y-3.5 rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-100">定时关闭</h3>
                {sleepTimer.active && (
                  <span className="rounded-full bg-sky-500/15 px-3 py-1 text-xs font-medium text-sky-300 tabular-nums">
                    剩余 {formatCountdown(sleepTimer.remainingSeconds)}（
                    {sleepTimer.action === "quit" ? "退出软件" : "暂停播放"}）
                  </span>
                )}
              </div>
              <div
                className={
                  "flex flex-wrap items-center gap-3 rounded-xl border border-white/6 " +
                  "bg-zinc-900/45 px-4 py-3 text-xs"
                }
              >
                <CustomSelect
                  value={String(timerHours)}
                  options={[0, 1, 2, 3, 4, 6, 8].map((h) => ({ value: String(h), label: `${h} 小时` }))}
                  onChange={(v) => setTimerHours(Number(v))}
                  className="min-w-[100px]"
                />
                <CustomSelect
                  value={String(timerMinutes)}
                  options={[0, 5, 10, 15, 20, 30, 45, 50].map((m) => ({ value: String(m), label: `${m} 分钟` }))}
                  onChange={(v) => setTimerMinutes(Number(v))}
                  className="min-w-[100px]"
                />
                <CustomSelect
                  value={timerAction}
                  options={[
                    { value: "pause", label: "到点暂停播放" },
                    { value: "quit", label: "到点暂停并退出软件" },
                  ]}
                  onChange={(v) => setTimerAction(v as "pause" | "quit")}
                />
                <button
                  type="button"
                  onClick={() => {
                    const totalMin = timerHours * 60 + timerMinutes;
                    if (totalMin <= 0) {
                      onNotice("请选择大于 0 分钟的定时时间");
                      return;
                    }
                    startSleepTimer(totalMin, timerAction);
                    onNotice(`已开启定时关闭：${totalMin} 分钟后${timerAction === "quit" ? "退出" : "暂停"}`);
                  }}
                  className="ba-btn rounded-full bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500"
                >
                  {sleepTimer.active ? "重置定时" : "开启定时"}
                </button>
                {sleepTimer.active && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelSleepTimer();
                      onNotice("已取消定时关闭");
                    }}
                    className={
                      "ba-btn rounded-full border border-white/10 bg-white/[0.06] px-4 py-1.5 " +
                      "text-zinc-200 hover:bg-white/12"
                    }
                  >
                    取消定时
                  </button>
                )}
              </div>
            </section>

            <section className="surface-card space-y-3 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-zinc-100">窗口与系统集成</h3>
              <div className="space-y-2.5 rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3 text-xs">
                <div className="font-medium text-zinc-100">关闭主面板时</div>
                <CustomRadioGroup
                  value={settings.close_to_tray ? "tray" : "quit"}
                  onChange={(v) => onCloseToTrayChange(v === "tray")}
                  options={[
                    { value: "tray", label: "最小化到系统托盘（保持后台播放）" },
                    { value: "quit", label: "直接退出 BitAria" },
                  ]}
                />
              </div>
              {renderToggleRow(
                "开启 SMTC 与 Windows 全局媒体快捷键",
                "同步曲目封面与状态到系统媒体控制中心，并响应键盘播放/切歌硬件键",
                settings.global_media_keys_enabled,
                onGlobalMediaKeysChange,
              )}
            </section>
            <AudioAssociationCard onNotice={onNotice} />
          </div>
        )}

        {section === "playback" && (
          <div className="space-y-5">
            <section className="surface-card space-y-3 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-zinc-100">启动与续播</h3>
              {renderToggleRow(
                "程序启动时记住上一次播放队列与进度",
                "退出前自动保存播放队列、当前歌曲与精确进度到 playback_session.json，下次打开直接恢复",
                settings.remember_last_session,
                (v) => updateGeneral({ rememberLastSession: v }),
              )}
              {renderToggleRow(
                "程序启动时自动续播上次歌曲",
                "仅在开启“记住上一次播放进度”时生效，打开客户端后自动从上次位置恢复播放",
                settings.auto_play_on_startup,
                (v) => updateGeneral({ autoPlayOnStartup: v }),
              )}
              {renderToggleRow(
                "同步最近播放记录（网易云听歌打卡 Scrobble）",
                "曲目播放完成或切歌时自动上报听歌记录到当前登录账号",
                settings.scrobble_enabled,
                onScrobbleChange,
              )}
            </section>

            <section className="surface-card space-y-3 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-zinc-100">播放列表行为与输出引擎</h3>
              <div className="space-y-2.5 rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3 text-xs">
                <div className="font-medium text-zinc-100">双击单曲播放行为</div>
                <CustomRadioGroup
                  vertical
                  value={settings.double_click_replaces_queue ? "replace" : "append"}
                  onChange={(v) => updateGeneral({ doubleClickReplacesQueue: v === "replace" })}
                  options={[
                    { value: "replace", label: "双击单曲时，用当前单曲所在的歌曲列表替换播放队列" },
                    { value: "append", label: "双击单曲时，仅将当前单曲添加到播放队列" },
                  ]}
                />
              </div>
              <div className="rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3 text-xs">
                <div className="font-medium text-zinc-100">音频输出路由策略</div>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                  检测到 DacLock 音频宿主运行时默认启用零重采样独占直通；未启动时自动无缝回退至系统默认输出设备。
                </p>
              </div>
            </section>
          </div>
        )}

        {section === "shortcuts" && (
          <section className="surface-card space-y-4 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">自定义快捷键</h3>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  点击按键框后直接按下组合键完成修改，按 Esc 或点击空白处取消；点击右侧 × 可清空禁用
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetShortcuts();
                  onNotice("已恢复全部默认快捷键");
                }}
                className={
                  "ba-btn flex items-center gap-1.5 rounded-full border border-white/10 " +
                  "bg-white/[0.06] px-4 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.12]"
                }
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>恢复默认</span>
              </button>
            </div>
            <div className="divide-y divide-white/6 overflow-hidden rounded-xl border border-white/8">
              {SHORTCUT_DEFINITIONS.map((def) => {
                const combo = shortcutMap[def.id];
                const isRecording = recordingId === def.id;
                return (
                  <div
                    key={def.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900/35 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-medium text-zinc-100">{def.label}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">系统全局：{def.globalDesc}</div>
                    </div>
                    <div className="flex items-center gap-2" onMouseDown={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setRecordingId(isRecording ? null : def.id)}
                        className={`ba-btn min-w-[164px] rounded-full border px-4 py-1.5 font-mono text-xs ${
                          isRecording
                            ? "border-sky-400 bg-sky-500/20 text-sky-300 ring-2 ring-sky-400/30"
                            : combo
                              ? "border-white/12 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12]"
                              : "border-dashed border-white/12 bg-transparent text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {isRecording ? "请按下组合键 (Esc取消)" : formatShortcutLabel(combo)}
                      </button>
                      <button
                        type="button"
                        disabled={!combo}
                        onClick={() => {
                          updateShortcut(def.id, "");
                          onNotice(`已删除「${def.label}」快捷键`);
                        }}
                        title="删除并禁用该快捷键"
                        className={
                          "ba-btn flex h-8 w-8 items-center justify-center rounded-full " +
                          "border border-white/10 bg-white/[0.05] text-zinc-400 " +
                          "hover:bg-rose-500/20 hover:text-rose-400 disabled:opacity-25"
                        }
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {renderToggleRow(
              "启用系统全局媒体快捷键",
              "应用最小化到托盘或处于后台时继续响应系统媒体键",
              settings.global_media_keys_enabled,
              onGlobalMediaKeysChange,
            )}
          </section>
        )}

        {section === "audio_cache" && (
          <div className="space-y-5">
            <section className="surface-card space-y-4 rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-zinc-100">音质播放设置</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {QUALITY_OPTIONS.filter((opt) => settings.show_ai_qualities || !opt.isAi).map((opt) => {
                  const active = settings.quality_tier === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onQualityChange(opt.value)}
                      className={
                        "ba-btn flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs " +
                        (active
                          ? "border-sky-400/50 bg-sky-500/12 text-white"
                          : "border-white/8 bg-zinc-900/45 text-zinc-300 hover:bg-zinc-900/80")
                      }
                    >
                      <span className="truncate font-medium">{opt.label}</span>
                      {opt.badge && (
                        <span
                          className={`ml-1.5 shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            opt.badge === "SVIP"
                              ? "bg-amber-400/20 text-amber-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {renderToggleRow(
                "显示 AI 空间 / 增强音质档位",
                "开启后展示高清臻音、沉浸环绕声、全景声、杜比与超清母带",
                settings.show_ai_qualities,
                onShowAiQualitiesChange,
              )}
            </section>

            <DownloadDirSection
              storageInfo={storageInfo}
              namingFormat={settings.download_naming_format ?? "artist_title"}
              onNamingFormatChange={(fmt) => updateGeneral({ downloadNamingFormat: fmt })}
              onStorageUpdated={setStorageInfo}
              onLibraryChanged={onScanLocalLibrary}
              onNotice={onNotice}
            />

            <section className="surface-card space-y-4 rounded-2xl p-5 text-xs">
              <h3 className="text-sm font-semibold text-zinc-100">在线音频流缓存（用于秒跳与复用）</h3>
              <div
                className={
                  "flex flex-wrap items-center justify-between gap-3 rounded-xl " +
                  "border border-white/6 bg-zinc-900/45 px-4 py-3"
                }
              >
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-zinc-100">缓存目录</div>
                  <div className="mt-1 truncate font-mono text-[11px] text-zinc-400">
                    {storageInfo?.audio_cache_dir ?? "加载中..."}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-zinc-300 tabular-nums">
                    已占用 {storageInfo ? formatBytes(storageInfo.audio_cache_bytes) : "—"}
                  </span>
                  <button
                    type="button"
                    disabled={clearingCache}
                    onClick={() => void handleClearCache()}
                    className={
                      "ba-btn rounded-full border border-white/12 bg-white/[0.06] px-4 py-1.5 " +
                      "text-zinc-200 hover:bg-white/12 disabled:opacity-40"
                    }
                  >
                    {clearingCache ? "清理中..." : "清除缓存"}
                  </button>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-100">缓存最大占用上限</span>
                  <span className="font-mono text-sky-300 tabular-nums">
                    {settings.audio_cache_max_mb >= 1024
                      ? `${(settings.audio_cache_max_mb / 1024).toFixed(1)} GB`
                      : `${settings.audio_cache_max_mb} MB`}
                  </span>
                </div>
                <input
                  type="range"
                  min={512}
                  max={10240}
                  step={512}
                  value={Math.max(512, Math.min(10240, settings.audio_cache_max_mb))}
                  onChange={(e) => updateGeneral({ audioCacheMaxMb: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
                <div className="flex justify-between text-[10px] text-zinc-500">
                  <span>512 MB</span>
                  <span>2 GB</span>
                  <span>5 GB</span>
                  <span>10 GB</span>
                </div>
              </div>
            </section>

            <section className="surface-card space-y-3 rounded-2xl p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">本地音乐扫描目录</h3>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    添加目录后自动递归扫描 FLAC / NCM / WAV / ALAC / M4A / MP3 / OGG 标签
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => void handlePickFolder()}
                    className={
                      "ba-btn flex items-center gap-1 rounded-full border border-white/10 " +
                      "bg-white/[0.07] px-3.5 py-1.5 text-zinc-200 hover:bg-white/[0.14]"
                    }
                  >
                    <PlusIcon size={13} />
                    <span>浏览添加</span>
                  </button>
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => void onScanLocalLibrary()}
                    className={
                      "ba-btn flex items-center gap-1 rounded-full bg-sky-600 px-4 py-1.5 " +
                      "font-medium text-white hover:bg-sky-500 disabled:opacity-40"
                    }
                  >
                    <RefreshIcon size={12} className={localBusy ? "animate-spin" : ""} />
                    <span>重新扫描</span>
                  </button>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = folderInput.trim();
                  if (trimmed !== "") {
                    void onAddLocalFolder(trimmed).then(() => setFolderInput(""));
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={folderInput}
                  onChange={(e) => setFolderInput(e.target.value)}
                  placeholder="手动输入本地目录路径..."
                  className={
                    "min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] " +
                    "px-4 py-1.5 font-mono text-zinc-100 placeholder-zinc-500 outline-none focus:border-sky-500/50"
                  }
                />
                <button
                  type="submit"
                  disabled={localBusy || folderInput.trim() === ""}
                  className={
                    "ba-btn rounded-full border border-white/10 bg-white/[0.08] px-4 py-1.5 " +
                    "text-zinc-200 hover:bg-white/[0.16] disabled:opacity-40"
                  }
                >
                  添加路径
                </button>
              </form>
              {settings.local_folders.length > 0 ? (
                <div className="space-y-1.5">
                  {settings.local_folders.map((folder) => (
                    <div
                      key={folder}
                      className={
                        "flex items-center justify-between gap-2 rounded-lg " +
                        "border border-white/8 bg-zinc-900/60 px-3 py-2"
                      }
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FolderIcon size={14} className="shrink-0 text-sky-400" />
                        <span className="truncate font-mono text-zinc-200">{folder}</span>
                      </div>
                      <button
                        type="button"
                        disabled={localBusy}
                        onClick={() => void onRemoveLocalFolder(folder)}
                        className={
                          "ba-btn flex shrink-0 items-center gap-1 rounded-full px-3 py-1 " +
                          "text-[11px] text-rose-400 hover:bg-rose-500/15"
                        }
                      >
                        <TrashIcon size={12} />
                        <span>移除</span>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-white/6 bg-zinc-900/40 p-3 text-center text-zinc-500">
                  尚未添加本地音乐扫描目录
                </div>
              )}
            </section>
          </div>
        )}

        {section === "lyrics" && (
          <section className="surface-card space-y-3 rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-zinc-100">桌面悬浮歌词</h3>
            {renderToggleRow(
              "启用桌面悬浮歌词窗口",
              "在桌面顶层显示无边框悬浮歌词，随时同步当前播放进度与译文",
              lyricsState.visible,
              () =>
                void bitariaApi
                  .toggleDesktopLyrics()
                  .then(setLyricsState)
                  .catch((err: unknown) => onNotice(`切换桌面歌词失败: ${String(err)}`)),
            )}
            {renderToggleRow(
              "锁定桌面歌词（鼠标穿透防误触）",
              "开启后歌词窗口忽略鼠标点击，不再遮挡下方窗口交互",
              lyricsState.locked,
              (locked) =>
                void bitariaApi
                  .setDesktopLyricsLocked(locked)
                  .then(setLyricsState)
                  .catch((err: unknown) => onNotice(`设置歌词锁定失败: ${String(err)}`)),
            )}
          </section>
        )}

        {section === "plugins" && <PluginSettingsSection onNotice={onNotice} />}

        {section === "about" && <AboutCreditsSection storageInfo={storageInfo} />}
      </div>
    </div>
  );
}
