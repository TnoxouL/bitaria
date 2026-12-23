import { useEffect, useState } from "react";
import { bitariaApi } from "../../api";
import { useI18n } from "../../i18n";
import type { AudioAssociationStatus } from "../../types";

const LOSSLESS_EXTS = ["flac", "ncm", "wav", "alac", "ape", "dsf"];

interface AudioAssociationCardProps {
  onNotice: (msg: string) => void;
}

export function AudioAssociationCard({ onNotice }: AudioAssociationCardProps) {
  const { t } = useI18n();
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
            ? t.assoc.appliedMsg(next.registered_extensions)
            : t.assoc.clearedMsg,
        );
      })
      .catch((err) => onNotice(`${t.assoc.failedPrefix}${String(err)}`))
      .finally(() => setSaving(false));
  }

  return (
    <section className="surface-card space-y-3.5 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">{t.assoc.title}</h3>
          <p className="mt-0.5 text-[11px] text-zinc-400">{t.assoc.desc}</p>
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
              {t.assoc.losslessOnly}
            </button>
            <button
              type="button"
              onClick={() => setSelected(status.available_extensions)}
              className={
                "ba-btn rounded-full border border-white/10 bg-white/[0.06] " +
                "px-3 py-1 text-[11px] text-zinc-200 hover:bg-white/[0.12]"
              }
            >
              {t.assoc.selectAll}
            </button>
            <button
              type="button"
              onClick={() => setSelected([])}
              className={
                "ba-btn rounded-full border border-white/10 bg-white/[0.06] " +
                "px-3 py-1 text-[11px] text-zinc-400 hover:bg-white/[0.12] hover:text-zinc-100"
              }
            >
              {t.assoc.clearAll}
            </button>
          </div>
        )}
      </div>

      {!status.supported ? (
        <div className="rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3 text-xs text-zinc-400">
          {t.assoc.unsupported}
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
                    "ba-btn cursor-pointer rounded-full border px-3.5 py-1.5 text-xs " +
                    "font-medium uppercase tracking-wide " +
                    (active
                      ? "ba-accent-soft"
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
              {t.assoc.selectedSummary(selected.length, status.available_extensions.length)}
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={applyChanges}
              className={
                "ba-btn ba-accent-solid cursor-pointer rounded-full px-4 py-1.5 text-xs " +
                "font-medium disabled:opacity-50"
              }
            >
              {saving ? t.assoc.applying : t.assoc.apply}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
