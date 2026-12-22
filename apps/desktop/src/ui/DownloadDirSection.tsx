import { useState } from "react";
import { ArrowRightLeft, FolderOpen, HardDriveDownload } from "lucide-react";
import { bitariaApi } from "../api";
import { CustomSelect } from "../components/UiControls";
import type { StoragePathsInfo } from "../types";

const NAMING_OPTIONS = [
  { value: "artist_title", label: "歌手 - 歌曲名（默认）" },
  { value: "title_artist", label: "歌曲名 - 歌手" },
  { value: "title_only", label: "仅歌曲名" },
  { value: "artist_album_title", label: "歌手 - 专辑 - 歌曲名" },
];

interface DownloadDirSectionProps {
  storageInfo: StoragePathsInfo | null;
  namingFormat: string;
  onNamingFormatChange: (fmt: string) => void;
  onStorageUpdated: (info: StoragePathsInfo) => void;
  onLibraryChanged: () => Promise<void>;
  onNotice: (msg: string) => void;
}

export function DownloadDirSection({
  storageInfo,
  namingFormat,
  onNamingFormatChange,
  onStorageUpdated,
  onLibraryChanged,
  onNotice,
}: DownloadDirSectionProps) {
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currentDir = storageInfo?.download_dir ?? "加载中...";

  async function handleChooseDir() {
    try {
      const picked = await bitariaApi.pickLocalFolder();
      if (!picked || picked.trim() === "") return;
      if (picked.trim().toLowerCase() === currentDir.trim().toLowerCase()) {
        onNotice("所选目录与当前下载路径相同");
        return;
      }
      setPendingDir(picked.trim());
    } catch (err: unknown) {
      onNotice(`选择下载目录失败: ${String(err)}`);
    }
  }

  async function applyChange(migrateFiles: boolean) {
    if (!pendingDir) return;
    setBusy(true);
    try {
      const res = await bitariaApi.setDownloadDir(pendingDir, migrateFiles);
      const updated = await bitariaApi.getStorageInfo();
      onStorageUpdated(updated);
      await onLibraryChanged();
      setPendingDir(null);
      onNotice(
        migrateFiles
          ? `下载目录已切换，已迁移 ${res.migrated_files} 个音频文件至新目录`
          : "下载目录已切换，新下载曲目将保存到新路径",
      );
    } catch (err: unknown) {
      onNotice(`更改下载目录失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="surface-card space-y-3 rounded-2xl p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <HardDriveDownload className="h-4 w-4 text-sky-400" />
              <span>音乐下载路径</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              下载的音频自动保存至此目录，并默认纳入「本地与已下载」曲库扫描范围
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleChooseDir()}
            className={
              "ba-btn flex items-center gap-1.5 rounded-full bg-sky-600 px-4 py-2 " +
              "text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-40"
            }
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>更改目录</span>
          </button>
        </div>
        <div
          className={
            "rounded-xl border border-white/8 bg-white/[0.04] px-3.5 py-2.5 " +
            "font-mono text-[11px] text-zinc-200"
          }
        >
          {currentDir}
        </div>
        <div
          className={
            "flex flex-wrap items-center justify-between gap-3 rounded-xl " +
            "border border-white/6 bg-white/[0.03] px-3.5 py-2.5"
          }
        >
          <div>
            <div className="font-medium text-zinc-100">下载文件命名格式</div>
            <div className="mt-0.5 text-[11px] text-zinc-400">
              下载时自动按所选格式命名，并内嵌标题、艺人、专辑与封面元数据
            </div>
          </div>
          <CustomSelect
            value={namingFormat || "artist_title"}
            options={NAMING_OPTIONS}
            onChange={(v) => {
              onNamingFormatChange(v);
              onNotice("已更新下载文件命名格式");
            }}
          />
        </div>
      </section>

      {pendingDir !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="squircle-card w-full max-w-md space-y-4 bg-[var(--ba-bg-elevated)] p-6 text-xs shadow-2xl">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-zinc-100">
              <ArrowRightLeft className="h-4 w-4 text-sky-400" />
              <span>更改下载路径并迁移文件？</span>
            </div>
            <p className="leading-relaxed text-zinc-400">
              即将把默认下载目录修改为以下路径，是否将原下载目录中已有的音乐文件一并迁移到新位置？
            </p>
            <div className="space-y-1.5 rounded-xl border border-white/8 bg-white/[0.04] p-3 font-mono text-[11px]">
              <div className="truncate text-zinc-400">原目录：{currentDir}</div>
              <div className="truncate text-sky-400">新目录：{pendingDir}</div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingDir(null)}
                className="ba-btn rounded-full bg-white/[0.06] px-4 py-2 text-zinc-300 hover:bg-white/[0.12]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyChange(false)}
                className="ba-btn rounded-full bg-white/[0.1] px-4 py-2 text-zinc-100 hover:bg-white/[0.18]"
              >
                仅切换路径
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void applyChange(true)}
                className="ba-btn rounded-full bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500"
              >
                {busy ? "迁移中..." : "迁移文件并切换"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
