import type { StoragePathsInfo } from "../types";

const OPEN_SOURCE_CREDITS = [
  {
    name: "BetterNCM & 社区插件生态",
    repo: "https://github.com/std-microblock/BetterNCM",
    note: "致敬其开放插件生态设计，以及 MaterialYouTheme 动态莫奈配色、Apple Music-like Lyrics (AMLL) 逐字歌词与各类听歌效率插件的启发。",
  },
  {
    name: "Day-night-toggle-button",
    repo: "https://github.com/Xiumuzaidiao/Day-night-toggle-button",
    note: "致敬顶栏明暗主题切换开关的日月云星动效创意与视觉结构参考。",
  },
  {
    name: "html-liquid-glass-effect-webgl",
    repo: "https://github.com/rxing365/html-liquid-glass-effect-webgl",
    note: "致敬 WebGL 流体折射毛玻璃着色器实现思路。",
  },
  {
    name: "FFmpeg & Symphonia / Tauri 2",
    repo: "https://ffmpeg.org · https://v2.tauri.app",
    note: "致敬底层音频解码引擎与轻量级原生桌面应用框架。",
  },
];

export function AboutCreditsSection({ storageInfo }: { storageInfo: StoragePathsInfo | null }) {
  return (
    <div className="space-y-4 text-xs">
      <section className="surface-card space-y-4 rounded-2xl p-5">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">BitAria Desktop</h3>
          <p className="mt-1 leading-relaxed text-zinc-400">
            原生 Rust + Tauri 2 + FFmpeg 高解析度音乐播放器，支持 DacLock 零重采样直通、异步流缓存秒跳与插件化界面及功能扩展体系。
          </p>
        </div>
        <div
          className={
            "space-y-1.5 rounded-xl border border-white/6 bg-white/[0.04] p-4 " +
            "font-mono text-[11px] text-zinc-300"
          }
        >
          <div>配置根目录：{storageInfo?.config_dir ?? "—"}</div>
          <div>音乐下载目录：{storageInfo?.download_dir ?? "—"}</div>
          <div>插件目录：{storageInfo?.plugins_dir ?? "—"}</div>
          <div>音频缓存目录：{storageInfo?.audio_cache_dir ?? "—"}</div>
        </div>
      </section>

      <section className="surface-card space-y-3 rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-zinc-100">开源致敬与灵感来源</h3>
        <p className="text-[11px] text-zinc-400">
          BitAria 的交互质感与组件设计致敬并学习了以下优秀开源项目（完整致谢清单见仓库 docs/CREDITS.md）：
        </p>
        <div className="space-y-2">
          {OPEN_SOURCE_CREDITS.map((credit) => (
            <div
              key={credit.name}
              className="rounded-xl border border-white/8 bg-white/[0.03] px-4 py-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-zinc-100">{credit.name}</span>
                <span className="font-mono text-[10px] text-sky-400">{credit.repo}</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{credit.note}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
