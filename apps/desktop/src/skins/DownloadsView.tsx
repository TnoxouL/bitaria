import { Cloud, Download, FolderOpen } from "lucide-react";

interface DownloadsViewProps {
  onOpenCloud: () => void;
  onOpenLocal: () => void;
}

export function DownloadsView({ onOpenCloud, onOpenLocal }: DownloadsViewProps) {
  return (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-4xl space-y-7">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
            DOWNLOADS &amp; CLOUD
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">下载与音乐云盘</h1>
          <p className="mt-1 text-xs text-zinc-400">
            离线无损下载队列与网易云音乐云盘入口，后续将支持批量无损缓存与标签写入
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenCloud}
            className={
              "flex items-center gap-4 rounded-2xl bg-white/[0.04] p-5 text-left " +
              "ring-1 ring-white/8 transition hover:bg-white/[0.08]"
            }
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-300">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">我的音乐云盘</div>
              <div className="mt-0.5 text-xs text-zinc-400">浏览并原码直通播放云盘内上传的无损母带</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenLocal}
            className={
              "flex items-center gap-4 rounded-2xl bg-white/[0.04] p-5 text-left " +
              "ring-1 ring-white/8 transition hover:bg-white/[0.08]"
            }
          >
            <div
              className={
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl " +
                "bg-emerald-500/15 text-emerald-300"
              }
            >
              <FolderOpen className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">本地无损目录</div>
              <div className="mt-0.5 text-xs text-zinc-400">管理已扫描的本地 FLAC / WAV / DSD 音频文件夹</div>
            </div>
          </button>
        </div>

        <div className="rounded-3xl bg-white/[0.03] px-8 py-14 text-center">
          <Download className="mx-auto h-8 w-8 text-zinc-600" />
          <div className="mt-3 text-sm font-medium text-zinc-300">当前无进行中的下载任务</div>
          <div className="mt-1 text-xs text-zinc-500">
            在线听歌已启用内存与分段直通缓冲，后续版本将开放离线 FLAC 落盘下载管理
          </div>
        </div>
      </div>
    </div>
  );
}
