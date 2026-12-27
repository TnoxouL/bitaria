import { useEffect, useRef, useState } from "react";
import { BookOpen, Heart, Loader2, Play, Sparkles } from "lucide-react";
import { bitariaApi } from "../api";
import type { TrackSummary } from "../types";

interface TrackWikiResult {
  styles: string[];
  languages: string[];
  bpm: string;
  summary: string;
}

interface TrackInsightPopoverProps {
  track: TrackSummary;
}

export function TrackInsightPopover({ track }: TrackInsightPopoverProps) {
  const [redDesc, setRedDesc] = useState<string>("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wiki, setWiki] = useState<TrackWikiResult | null>(null);
  const [simi, setSimi] = useState<TrackSummary[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const providerId = track.provider_id || "netease";

  useEffect(() => {
    setRedDesc("");
    setWiki(null);
    setSimi([]);
    setOpen(false);
    let cancelled = false;
    void (
      bitariaApi.providerInvokeExtension(providerId, "track.red_count", {
        track_id: track.id,
      }) as Promise<{ count?: number; count_desc?: string }>
    )
      .then((res) => {
        if (cancelled) return;
        const desc = res?.count_desc?.trim();
        if (desc) {
          setRedDesc(desc);
        } else if (typeof res?.count === "number" && res.count > 0) {
          setRedDesc(res.count >= 10000 ? `${(res.count / 10000).toFixed(1)}w` : String(res.count));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [providerId, track.id]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current !== null && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  async function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (wiki !== null || simi.length > 0) return;
    setLoading(true);
    try {
      const [wikiRes, simiRes] = await Promise.allSettled([
        bitariaApi.providerInvokeExtension(providerId, "track.wiki", {
          track_id: track.id,
        }) as Promise<TrackWikiResult>,
        bitariaApi.providerInvokeExtension(providerId, "catalog.simi_tracks", {
          track_id: track.id,
          limit: 6,
        }) as Promise<{ tracks?: TrackSummary[] }>,
      ]);
      if (wikiRes.status === "fulfilled" && wikiRes.value) {
        setWiki(wikiRes.value);
      }
      if (simiRes.status === "fulfilled" && Array.isArray(simiRes.value?.tracks)) {
        setSimi(simiRes.value.tracks);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div ref={boxRef} className="relative flex items-center gap-1.5">
      {redDesc !== "" && (
        <span
          title="全站红心收藏数"
          className={
            "inline-flex items-center gap-1 rounded-full bg-white/[0.06] " +
            "px-2 py-0.5 text-[10px] text-rose-300/90"
          }
        >
          <Heart className="h-2.5 w-2.5 fill-current" />
          <span className="tabular-nums">{redDesc}</span>
        </span>
      )}
      <button
        type="button"
        onClick={() => void toggleOpen()}
        title="歌曲百科与相似推荐"
        className={
          "flex h-7 w-7 cursor-pointer items-center justify-center rounded-full " +
          "text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
        }
      >
        <BookOpen className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          className={
            "absolute bottom-full right-0 z-50 mb-2 w-72 rounded-2xl border border-white/12 " +
            "bg-zinc-950/95 p-3.5 text-xs text-zinc-200 shadow-2xl shadow-black/80 backdrop-blur-2xl"
          }
        >
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-zinc-100">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>歌曲百科与相似推荐</span>
          </div>
          {loading ? (
            <div className="flex items-center justify-center gap-1.5 py-5 text-[11px] text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>加载中...</span>
            </div>
          ) : (
            <div className="space-y-3">
              {wiki && (wiki.styles.length > 0 || wiki.languages.length > 0 || wiki.bpm || wiki.summary) ? (
                <div className="space-y-1.5 rounded-xl bg-white/[0.04] p-2.5 text-[11px]">
                  {wiki.styles.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {wiki.styles.map((s) => (
                        <span key={s} className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-zinc-200">
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                  {wiki.languages.length > 0 && (
                    <div className="text-zinc-400">语种：{wiki.languages.join(" / ")}</div>
                  )}
                  {wiki.bpm && <div className="text-zinc-400">官方标注 BPM：{wiki.bpm}</div>}
                  {wiki.summary && <div className="text-zinc-400">{wiki.summary}</div>}
                </div>
              ) : (
                <div className="text-[11px] text-zinc-500">暂无百科标签</div>
              )}

              {simi.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] text-zinc-500">相似歌曲</div>
                  <div className="space-y-0.5">
                    {simi.map((t, idx) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          void bitariaApi
                            .replaceQueueAndPlay(
                              simi.map((item) => ({ source_type: "provider_track", track: item })),
                              idx,
                            )
                            .catch(() => {});
                          setOpen(false);
                        }}
                        className={
                          "flex w-full cursor-pointer items-center gap-2 rounded-lg " +
                          "px-2 py-1.5 text-left hover:bg-white/[0.08]"
                        }
                      >
                        <Play className="h-3 w-3 shrink-0 text-zinc-400" />
                        <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-100">{t.title}</span>
                        <span className="max-w-[80px] truncate text-[10px] text-zinc-500">{t.artists[0] ?? ""}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
