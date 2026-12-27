import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Music } from "lucide-react";
import { usePluginManager } from "../plugins/registry";
import { bitariaApi } from "../api";
import type { PlayableItem } from "../types";

const AUDIO_EXT_RE = /\.(flac|mp3|wav|m4a|aac|ogg|opus|alac|ape|dsf|dff|wv|ncm|aiff|aif)$/i;

function extractAudioPaths(paths: string[] | undefined): string[] {
  if (!Array.isArray(paths)) return [];
  return paths.filter((p) => AUDIO_EXT_RE.test(p.trim()));
}

function fileTitleFromPath(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? filePath;
  return base.replace(/\.[^.]+$/, "") || base;
}

export function GlobalAudioDropOverlay({ onNotice }: { onNotice: (msg: string) => void }) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [hoverCount, setHoverCount] = useState<number>(0);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    try {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (disposed) return;
          if (event.payload.type === "enter") {
            const audioPaths = extractAudioPaths(event.payload.paths);
            setHoverCount(audioPaths.length);
          } else if (event.payload.type === "leave") {
            setHoverCount(0);
          } else if (event.payload.type === "drop") {
            const audioPaths = extractAudioPaths(event.payload.paths);
            setHoverCount(0);
            if (audioPaths.length === 0) return;
            if (audioPaths.length === 1) {
              const first = audioPaths[0];
              void bitariaApi
                .playLocalFile(first)
                .then(() => onNotice(`开始播放：${fileTitleFromPath(first)}`))
                .catch((err: unknown) => onNotice(`播放拖入文件失败：${String(err)}`));
              return;
            }
            const items: PlayableItem[] = audioPaths.map((path) => ({
              source_type: "local_file",
              path,
              title: fileTitleFromPath(path),
            }));
            void bitariaApi
              .replaceQueueAndPlay(items, 0)
              .then(() => onNotice(`已开始播放 ${items.length} 首拖入的本地音频`))
              .catch((err: unknown) => onNotice(`播放拖入队列失败：${String(err)}`));
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      void 0;
    }
    return () => {
      disposed = true;
      setHoverCount(0);
      if (unlisten) unlisten();
    };
  }, [onNotice]);

  if (hoverCount <= 0) return null;

  return (
    <div
      className={
        "pointer-events-none fixed inset-0 z-[950] flex items-center justify-center p-8 backdrop-blur-md " +
        (isLight ? "bg-white/65" : "bg-zinc-950/55")
      }
    >
      <div
        className={
          "flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed " +
          "border-[var(--ba-accent)]/75 px-12 py-9 text-center " +
          (isLight
            ? "bg-white/95 shadow-[0_12px_32px_rgba(15,23,42,0.12)]"
            : "bg-zinc-900/90 shadow-[0_12px_32px_rgba(0,0,0,0.4)]")
        }
      >
        <div
          className={
            "flex h-14 w-14 items-center justify-center rounded-2xl " +
            "bg-[var(--ba-accent)]/15 text-[var(--ba-accent)]"
          }
        >
          <Music className="h-7 w-7" />
        </div>
        <div className={`text-base font-semibold ${isLight ? "text-zinc-900" : "text-white"}`}>
          松开立即播放 {hoverCount} 首本地音频
        </div>
        <div className={`text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
          支持 FLAC / WAV / MP3 / M4A / DSD / NCM 等无损与主流格式
        </div>
      </div>
    </div>
  );
}
