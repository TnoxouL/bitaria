import { useEffect, useState } from "react";
import { Calendar, Compass, Disc3, Heart, Play, Radar, Radio, Sparkles } from "lucide-react";
import { bitariaApi } from "../api";
import type { AuthSessionStatus, PlaylistSummary, TrackSummary } from "../types";
import { formatDurationMs } from "../utils/format";

interface HomeGalleryViewProps {
  auth: AuthSessionStatus | null;
  playlists: PlaylistSummary[];
  onOpenLikedPlaylist: (playlist: PlaylistSummary) => void;
  onOpenDaily: () => void;
  onOpenRoaming: () => void;
  onOpenRadar: () => void;
  onOpenDiscover: () => void;
  onOpenPlaylists: () => void;
  onStartHeartbeat: () => void;
  onPlayTracks: (tracks: TrackSummary[], startIndex: number) => void;
  onNotice: (msg: string) => void;
}

export function HomeGalleryView({
  auth,
  playlists,
  onOpenLikedPlaylist,
  onOpenDaily,
  onOpenRoaming,
  onOpenRadar,
  onOpenDiscover,
  onOpenPlaylists,
  onStartHeartbeat,
  onPlayTracks,
  onNotice,
}: HomeGalleryViewProps) {
  const [recentTracks, setRecentTracks] = useState<TrackSummary[]>([]);
  const [dailyPreview, setDailyPreview] = useState<TrackSummary[]>([]);
  const likedPlaylist = playlists[0] ?? null;
  const todayNum = new Date().getDate();

  useEffect(() => {
    if (!auth?.logged_in) {
      setRecentTracks([]);
      setDailyPreview([]);
      return;
    }
    void bitariaApi
      .recentTracks(8)
      .then(setRecentTracks)
      .catch(() => {});
    void bitariaApi
      .dailyRecommend()
      .then((list) => setDailyPreview(list.slice(0, 6)))
      .catch(() => {});
  }, [auth?.logged_in]);

  async function handleQuickPlayRoaming() {
    try {
      const list = await bitariaApi.personalFmMode("DEFAULT", null, 10);
      if (list.length > 0) {
        onPlayTracks(list, 0);
      } else {
        onOpenRoaming();
      }
    } catch (err: unknown) {
      onNotice(`启动私人漫游失败: ${String(err)}`);
    }
  }

  async function handleQuickPlayDaily() {
    if (dailyPreview.length > 0) {
      onPlayTracks(dailyPreview, 0);
      return;
    }
    onOpenDaily();
  }

  return (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-5xl space-y-9">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
              HOME · FOR YOU
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              {auth?.logged_in ? `欢迎回来，${auth.nickname ?? "聆听者"}` : "开始你的无损聆听"}
            </h1>
          </div>
          <button
            type="button"
            onClick={onStartHeartbeat}
            className={
              "flex items-center gap-2 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 " +
              "px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-500/20 " +
              "transition hover:brightness-110"
            }
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>开启心动模式</span>
          </button>
        </div>

        <section className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          <div
            onClick={() => {
              if (likedPlaylist !== null) {
                onOpenLikedPlaylist(likedPlaylist);
              } else {
                onOpenPlaylists();
              }
            }}
            className={
              "group relative aspect-square cursor-pointer overflow-hidden rounded-3xl " +
              "bg-gradient-to-br from-rose-500/80 via-fuchsia-700/75 to-indigo-950 p-5 " +
              "shadow-xl ring-1 ring-white/12 transition duration-500 hover:-translate-y-1"
            }
          >
            {likedPlaylist?.cover_url && (
              <img
                src={likedPlaylist.cover_url}
                alt=""
                className={
                  "pointer-events-none absolute inset-0 h-full w-full object-cover " +
                  "opacity-35 transition duration-500 group-hover:scale-105"
                }
              />
            )}
            <div
              className={
                "pointer-events-none absolute inset-0 bg-gradient-to-t " +
                "from-black/80 via-black/25 to-transparent"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Heart className="h-4 w-4 text-rose-200" fill="currentColor" />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartHeartbeat();
                  }}
                  className={
                    "rounded-full bg-black/40 px-2.5 py-1 text-[10px] font-medium " +
                    "text-rose-200 backdrop-blur-md hover:bg-rose-500 hover:text-white"
                  }
                >
                  心动
                </button>
              </div>
              <div>
                <div className="text-lg font-bold text-white">我喜欢的音乐</div>
                <div className="mt-0.5 text-xs text-white/75">
                  {likedPlaylist !== null ? `${likedPlaylist.track_count} 首红心收藏` : "登录后同步红心歌单"}
                </div>
              </div>
            </div>
          </div>

          <div
            onClick={onOpenRoaming}
            className={
              "group relative aspect-square cursor-pointer overflow-hidden rounded-3xl " +
              "bg-gradient-to-br from-sky-500/80 via-blue-700/80 to-slate-950 p-5 " +
              "shadow-xl ring-1 ring-white/12 transition duration-500 hover:-translate-y-1"
            }
          >
            <div
              className={
                "pointer-events-none absolute -right-8 -top-8 h-36 w-36 " +
                "rounded-full bg-sky-300/25 blur-2xl"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Radio className="h-4 w-4 text-sky-100" />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleQuickPlayRoaming();
                  }}
                  className={
                    "flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-950 " +
                    "opacity-90 shadow-lg transition group-hover:scale-105 group-hover:opacity-100"
                  }
                  title="立即开始私人漫游"
                >
                  <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                </button>
              </div>
              <div>
                <div className="text-lg font-bold text-white">私人 FM · 漫游</div>
                <div className="mt-0.5 text-xs text-white/75">默认 / 熟悉 / 探索 / 情绪场景</div>
              </div>
            </div>
          </div>

          <div
            onClick={onOpenDaily}
            className={
              "group relative aspect-square cursor-pointer overflow-hidden rounded-3xl " +
              "bg-gradient-to-br from-amber-500/85 via-orange-600/80 to-stone-950 p-5 " +
              "shadow-xl ring-1 ring-white/12 transition duration-500 hover:-translate-y-1"
            }
          >
            {dailyPreview[0]?.cover_url && (
              <img
                src={dailyPreview[0].cover_url}
                alt=""
                className={
                  "pointer-events-none absolute inset-0 h-full w-full object-cover " +
                  "opacity-35 transition duration-500 group-hover:scale-105"
                }
              />
            )}
            <div
              className={
                "pointer-events-none absolute inset-0 bg-gradient-to-t " +
                "from-black/80 via-black/25 to-transparent"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span
                  className={
                    "flex h-9 items-center gap-1.5 rounded-full bg-white/15 px-3 " +
                    "text-xs font-bold text-amber-100 backdrop-blur-md"
                  }
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>{todayNum} 日</span>
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleQuickPlayDaily();
                  }}
                  className={
                    "flex h-9 w-9 items-center justify-center rounded-full bg-white " +
                    "text-zinc-950 opacity-90 shadow-lg transition group-hover:scale-105"
                  }
                  title="播放每日推荐"
                >
                  <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                </button>
              </div>
              <div>
                <div className="text-lg font-bold text-white">每日推荐</div>
                <div className="mt-0.5 text-xs text-white/75">根据你的口味每日 06:00 更新</div>
              </div>
            </div>
          </div>

          <div
            onClick={onOpenRadar}
            className={
              "group relative aspect-square cursor-pointer overflow-hidden rounded-3xl " +
              "bg-gradient-to-br from-emerald-500/80 via-teal-700/80 to-zinc-950 p-5 " +
              "shadow-xl ring-1 ring-white/12 transition duration-500 hover:-translate-y-1"
            }
          >
            <div
              className={
                "pointer-events-none absolute -bottom-8 -right-8 h-40 w-40 " +
                "rounded-full bg-emerald-300/20 blur-2xl"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Radar className="h-4 w-4 text-emerald-100" />
                </span>
                <span className="rounded-full bg-black/35 px-2.5 py-1 text-[10px] text-emerald-200 backdrop-blur-md">
                  宝藏雷达
                </span>
              </div>
              <div>
                <div className="text-lg font-bold text-white">私人雷达</div>
                <div className="mt-0.5 text-xs text-white/75">挖掘你还没听过的好声音</div>
              </div>
            </div>
          </div>
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">最近播放 · 随时续听</h2>
            <button
              type="button"
              onClick={onOpenDiscover}
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-white"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>去发现更多专区</span>
            </button>
          </div>

          {recentTracks.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.03] px-6 py-8 text-center text-xs text-zinc-500">
              {auth?.logged_in
                ? "暂无最近播放记录，点击上方任意卡片立即开播"
                : "点击右上角登录后，首页将自动同步你的红心歌单、每日推荐与最近播放"}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {recentTracks.map((t, idx) => (
                <button
                  key={`${t.id}-${idx}`}
                  type="button"
                  onClick={() => onPlayTracks(recentTracks, idx)}
                  className={
                    "group flex items-center gap-3.5 rounded-2xl bg-white/[0.03] p-2.5 " +
                    "text-left transition hover:bg-white/[0.08]"
                  }
                >
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-zinc-900">
                    {t.cover_url ? (
                      <img src={t.cover_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Disc3 className="h-5 w-5 text-zinc-600" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-white">{t.title}</div>
                    <div className="mt-0.5 truncate text-xs text-zinc-400">
                      {t.artists.join(" / ")} · {t.album}
                    </div>
                  </div>
                  <span className="pr-1 text-[11px] tabular-nums text-zinc-500">
                    {formatDurationMs(t.duration_ms)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
