import { useEffect, useState } from "react";
import { bitariaApi } from "../../api";
import type { AudioAssociationStatus } from "../../types";

const LOSSLESS_EXTS = ["flac", "ncm", "wav", "alac", "ape", "dsf"];

interface AudioAssociationCardProps {
  onNotice: (msg: string) => void;
}

export function AudioAssociationCard({ onNotice }: AudioAssociationCardProps) {
  const [status, setStatus] = useState<AudioAssociationStatus | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void bitariaApi
      .getAudioAssociations()
      .then((st) => {
        setStatus(st);
        setSelected(st.registered_extensions);
      })
      .catch(() => {});
  }, []);

  if (status === null) return null;

  function toggleExt(ext: string) {
    setSelected((prev) => (prev.includes(ext) ? prev.filter((x) => x !== ext) : [...prev, ext]));
  }

  function applyChanges() {
    setSaving(true);
    void bitariaApi
      .setAudioAssociations(selected)
      .then((next) => {
        setStatus(next);
        setSelected(next.registered_extensions);
        onNotice(
          next.registered_extensions.length > 0
            ? `已关联 ${next.registered_extensions.map((e) => `.${e}`).join(" / ")} 音频格式`
            : "已清除 BitAria 的音频文件格式关联",
        );
      })
      .catch((err) => onNotice(`更新文件关联失败：${String(err)}`))
      .finally(() => setSaving(false));
  }

  return (
    <section className="surface-card space-y-3.5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">音频文件关联（可选）</h3>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            绝不强制劫持系统默认播放器；勾选并应用后，可在资源管理器直接双击以 BitAria 打开对应格式
          </p>
        </div>
        {status.supported && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelected(LOSSLESS_EXTS)}
              className={
                "ba-btn rounded-full border border-white/10 bg-white/[0.06] " +
                "px-3 py-1 text-[11px] text-zinc-200 hover:bg-white/[0.12]"
              }
            >
              仅选无损
            </button>
            <button
              type="button"
              onClick={() => setSelected(status.available_extensions)}
              className={
                "ba-btn rounded-full border border-white/10 bg-white/[0.06] " +
                "px-3 py-1 text-[11px] text-zinc-200 hover:bg-white/[0.12]"
              }
            >
              全选
            </button>
            <button
              type="button"
              onClick={() => setSelected([])}
              className={
                "ba-btn rounded-full border border-white/10 bg-white/[0.06] " +
                "px-3 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.12] hover:text-zinc-100"
              }
            >
              全部取消
            </button>
          </div>
        )}
      </div>

      {!status.supported ? (
        <div className="rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3 text-xs text-zinc-400">
          当前操作系统请通过系统文件管理器的“打开方式”将音频文件关联至 BitAria。
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {status.available_extensions.map((ext) => {
              const active = selected.includes(ext);
              return (
                <button
                  key={ext}
                  type="button"
                  onClick={() => toggleExt(ext)}
                  className={
                    "ba-btn rounded-full border px-3.5 py-1.5 text-xs font-medium uppercase tracking-wide " +
                    (active
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                      : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/[0.09] hover:text-zinc-100")
                  }
                >
                  .{ext}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-zinc-400">
              当前已选 {selected.length} / {status.available_extensions.length} 项（仅写入当前用户配置，无需管理员权限）
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={applyChanges}
              className={
                "ba-btn rounded-full bg-sky-500 px-4 py-1.5 text-xs " +
                "font-medium text-white hover:bg-sky-400 disabled:opacity-50"
              }
            >
              {saving ? "正在应用..." : "应用文件关联"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
