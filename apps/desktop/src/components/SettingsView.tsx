import { useState } from "react";
import { bitariaApi } from "../api";
import type { AudioQualityTier, AuthSessionStatus, PlaybackSettings } from "../types";
import { AuthPanel } from "./AuthPanel";
import { FolderIcon, PlusIcon, RefreshIcon, TrashIcon } from "./Icons";
import { PluginSettingsSection } from "../skins/PluginSettingsSection";

interface SettingsViewProps {
  settings: PlaybackSettings;
  auth: AuthSessionStatus | null;
  localBusy: boolean;
  onQualityChange: (tier: AudioQualityTier) => void;
  onShowAiQualitiesChange: (enabled: boolean) => void;
  onAllowUnblockChange: (enabled: boolean) => void;
  onScrobbleChange: (enabled: boolean) => void;
  onCloseToTrayChange: (enabled: boolean) => void;
  onGlobalMediaKeysChange: (enabled: boolean) => void;
  onAddLocalFolder: (path: string) => Promise<void>;
  onRemoveLocalFolder: (path: string) => Promise<void>;
  onScanLocalLibrary: () => Promise<void>;
  onAuthUpdated: (status: AuthSessionStatus) => void;
  onNotice: (msg: string) => void;
}

const QUALITY_OPTIONS: Array<{ value: AudioQualityTier; label: string; isAi: boolean }> = [
  { value: "standard", label: "标准音质 (Standard)", isAi: false },
  { value: "higher", label: "较高音质 (Higher)", isAi: false },
  { value: "exhigh", label: "极高音质 (HQ 320k)", isAi: false },
  { value: "lossless", label: "无损 FLAC (SQ 16-bit)", isAi: false },
  { value: "hires", label: "高解析度无损 (Hi-Res 24-bit)", isAi: false },
  { value: "jyeffect", label: "高清臻音 [AI]", isAi: true },
  { value: "sky", label: "沉浸环绕声 [AI]", isAi: true },
  { value: "vivid", label: "臻音全景声 [AI]", isAi: true },
  { value: "dolby", label: "杜比全景声 [AI]", isAi: true },
  { value: "jymaster", label: "超清母带 [AI / Master]", isAi: true },
];

export function SettingsView({
  settings,
  auth,
  localBusy,
  onQualityChange,
  onShowAiQualitiesChange,
  onAllowUnblockChange,
  onScrobbleChange,
  onCloseToTrayChange,
  onGlobalMediaKeysChange,
  onAddLocalFolder,
  onRemoveLocalFolder,
  onScanLocalLibrary,
  onAuthUpdated,
  onNotice,
}: SettingsViewProps) {
  const [folderInput, setFolderInput] = useState<string>("");
  const [settingsTab, setSettingsTab] = useState<"player" | "plugins">("player");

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

  function renderToggleRow(
    title: string,
    description: string,
    checked: boolean,
    onChange: (next: boolean) => void,
  ) {
    return (
      <label
        className={
          "flex cursor-pointer items-center justify-between gap-4 rounded-lg " +
          "border border-white/6 bg-zinc-900/50 px-3.5 py-2.5"
        }
      >
        <div>
          <div className="text-xs font-medium text-zinc-100">{title}</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">{description}</div>
        </div>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 shrink-0 accent-sky-500"
        />
      </label>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
              SETTINGS &amp; PLUGINS
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">设置与插件中心</h1>
          </div>

          <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-1">
            <button
              type="button"
              onClick={() => setSettingsTab("player")}
              className={`ba-btn rounded-full px-4 py-1.5 text-xs font-medium ${
                settingsTab === "player" ? "bg-white text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              播放器设置
            </button>
            <button
              type="button"
              onClick={() => setSettingsTab("plugins")}
              className={`ba-btn rounded-full px-4 py-1.5 text-xs font-medium ${
                settingsTab === "plugins" ? "bg-white text-zinc-950" : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              插件与商店
            </button>
          </div>
        </div>

        {settingsTab === "plugins" ? (
          <PluginSettingsSection onNotice={onNotice} />
        ) : (
          <>
        <AuthPanel auth={auth} onAuthUpdated={onAuthUpdated} onNotice={onNotice} />

        <section className="surface-card space-y-3 rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-zinc-100">音质与播放路由</h3>

          <div
            className={
              "flex flex-wrap items-center justify-between gap-4 rounded-lg " +
              "border border-white/6 bg-zinc-900/50 px-3.5 py-2.5"
            }
          >
            <div>
              <div className="text-xs font-medium text-zinc-100">默认首选音质档位</div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                在曲目支持的情况下优先请求该档位音频流，切换后立即对在播线上曲目生效
              </div>
            </div>
            <select
              value={settings.quality_tier}
              onChange={(e) => onQualityChange(e.target.value as AudioQualityTier)}
              className={
                "rounded-lg border border-white/10 bg-zinc-950 px-3 py-1.5 " +
                "text-xs text-zinc-100 outline-none focus:border-sky-500/50"
              }
            >
              {QUALITY_OPTIONS.filter((opt) => settings.show_ai_qualities || !opt.isAi).map(
                (opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ),
              )}
            </select>
          </div>

          {renderToggleRow(
            "显示 AI 空间 / 增强音质档位",
            "开启后在音质选择器中展示高清臻音、沉浸环绕声、全景声、杜比与超清母带",
            settings.show_ai_qualities,
            onShowAiQualitiesChange,
          )}

          {renderToggleRow(
            "允许灰歌第三方音源替换",
            "版权受限曲目尝试启用替代音源，命中时会在信号路径中显著标注",
            settings.allow_unblock,
            onAllowUnblockChange,
          )}

          {renderToggleRow(
            "启用网易云听歌打卡 (Scrobble)",
            "曲目播放完成或切歌时自动上报听歌记录到当前登录账号",
            settings.scrobble_enabled,
            onScrobbleChange,
          )}
        </section>

        <section className="surface-card space-y-3 rounded-xl p-4">
          <h3 className="text-sm font-semibold text-zinc-100">桌面驻留与全局快捷键</h3>

          {renderToggleRow(
            "关闭主窗口时最小化到系统托盘",
            "保持后台音频输出与无缝切歌，可通过托盘图标左键恢复窗口或右键退出",
            settings.close_to_tray,
            onCloseToTrayChange,
          )}

          {renderToggleRow(
            "启用 Windows 全局媒体快捷键",
            "注册键盘播放/暂停、上一首、下一首、停止硬件媒体键（被占用时安全降级）",
            settings.global_media_keys_enabled,
            onGlobalMediaKeysChange,
          )}
        </section>

        <section className="surface-card space-y-3 rounded-xl p-4 text-xs">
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
                  "flex items-center gap-1 rounded-lg border border-white/10 " +
                  "bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800"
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
                  "flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 " +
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
                "min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 " +
                "px-3 py-1.5 font-mono text-zinc-100 outline-none focus:border-sky-500/50"
              }
            />
            <button
              type="submit"
              disabled={localBusy || folderInput.trim() === ""}
              className={
                "rounded-lg border border-white/10 bg-zinc-800 px-3 py-1.5 " +
                "text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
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
                      "flex shrink-0 items-center gap-1 rounded px-2 py-1 " +
                      "text-[11px] text-rose-300 hover:bg-rose-500/15"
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
          </>
        )}
      </div>
    </div>
  );
}
