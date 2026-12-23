import { useEffect, useState } from "react";
import { ArrowDownCircle, Check, ChevronRight, Copy, Disc3, Heart, Play } from "lucide-react";
import { bitariaApi } from "../api";
import { ArtistTextLink } from "../components/ArtistTextLink";
import type { PlaylistSummary, SearchCategory, TrackSummary } from "../types";
import { openContextMenu } from "../ui/GlobalContextMenu";
import { pushToast } from "../ui/ToastStack";

interface CompositeSearchViewProps {
  keywords: string;
  likedIds: Set<string>;
  downloadedKeys?: Set<string>;
  onPlayTracks: (tracks: TrackSummary[], startIndex: number) => void;
  onToggleLike: (track: TrackSummary) => void;
  onDownloadTrack?: (track: TrackSummary) => void;
  onOpenArtist: (artistId: string) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onSwitchTab: (cat: SearchCategory) => void;
}

interface CompositeData {
  tracks: TrackSummary[];
  artists: PlaylistSummary[];
  playlists: PlaylistSummary[];
  albums: PlaylistSummary[];
}

export function CompositeSearchView({
  keywords,
  likedIds,
  downloadedKeys,
  onPlayTracks,
  onToggleLike,
  onDownloadTrack,
  onOpenArtist,
  onOpenAlbum,
  onOpenPlaylist,
  onSwitchTab,
}: CompositeSearchViewProps) {
  const [data, setData] = useState<CompositeData>({
    tracks: [],
    artists: [],
    playlists: [],
    albums: [],
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const kw = keywords.trim();
    if (kw === "") return;
    let cancelled = false;
    setLoading(true);
    void Promise.allSettled([
      bitariaApi.searchCatalog(kw, "track", 6, 0),
      bitariaApi.searchCatalog(kw, "artist", 2, 0),
      bitariaApi.searchCatalog(kw, "playlist", 6, 0),
      bitariaApi.searchCatalog(kw, "album", 5, 0),
    ]).then(([tRes, arRes, plRes, alRes]) => {
      if (cancelled) return;
      setData({
        tracks: tRes.status === "fulfilled" ? tRes.value.tracks : [],
        artists: arRes.status === "fulfilled" ? arRes.value.playlists : [],
        playlists: plRes.status === "fulfilled" ? plRes.value.playlists : [],
        albums: alRes.status === "fulfilled" ? alRes.value.playlists : [],
      });
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [keywords]);

  if (keywords.trim() === "") {
    return (
      <div className="py-16 text-center text-xs text-zinc-500">
        在顶部搜索框输入歌名、歌手、专辑或歌单关键词后回车即可搜索
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 py-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="h-24 animate-pulse rounded-2xl bg-white/[0.05]" />
          <div className="h-24 animate-pulse rounded-2xl bg-white/[0.05]" />
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      </div>
    );
  }

  const topArtist = data.artists[0] ?? null;
  const topPlaylist = data.playlists[0] ?? null;
  const hasAny =
    data.tracks.length > 0 ||
    data.artists.length > 0 ||
    data.playlists.length > 0 ||
    data.albums.length > 0;

  if (!hasAny) {
    return <div className="py-16 text-center text-xs text-zinc-500">未找到与「{keywords}」相关的综合结果</div>;
  }

  return (
    <div className="space-y-7 pb-8">
      {(topArtist || topPlaylist) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {topArtist && (
            <button
              type="button"
              onClick={() => onOpenArtist(topArtist.id)}
              className={
                "squircle-card surface-card flex items-center gap-4 p-4 text-left " +
                "transition hover:bg-white/[0.07]"
              }
            >
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-white/10">
                {topArtist.cover_url ? (
                  <img src={topArtist.cover_url} alt={topArtist.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-500">
                    <Disc3 className="h-7 w-7" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-zinc-100">歌手：{topArtist.title}</div>
                <div className="mt-1 text-xs text-zinc-400">
                  {topArtist.track_count > 0 ? `单曲 ${topArtist.track_count} 首` : "查看歌手主页与热门作品"}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
            </button>
          )}

          {topPlaylist && (
            <button
              type="button"
              onClick={() => onOpenPlaylist(topPlaylist.id)}
              className={
                "squircle-card surface-card flex items-center gap-4 p-4 text-left " +
                "transition hover:bg-white/[0.07]"
              }
            >
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] ring-1 ring-white/10">
                {topPlaylist.cover_url ? (
                  <img src={topPlaylist.cover_url} alt={topPlaylist.title} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-500">
                    <Disc3 className="h-7 w-7" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-zinc-100">歌单：{topPlaylist.title}</div>
                <div className="mt-1 truncate text-xs text-zinc-400">
                  {topPlaylist.description || `共 ${topPlaylist.track_count} 首曲目`}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
            </button>
          )}
        </div>
      )}

      {data.tracks.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onSwitchTab("track")}
              className="flex items-center gap-1 text-base font-bold text-zinc-100 hover:text-sky-400"
            >
              <span>单曲</span>
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onPlayTracks(data.tracks, 0)}
              className={
                "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1 " +
                "text-xs font-medium text-zinc-100 hover:bg-white/[0.15]"
              }
            >
              <Play className="h-3 w-3" fill="currentColor" />
              <span>播放</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {data.tracks.map((track, idx) => {
              const isLiked = likedIds.has(track.id);
              const isDownloaded = downloadedKeys?.has(track.title.trim().toLowerCase()) ?? false;
              return (
                <div
                  key={track.id}
                  onClick={() => onPlayTracks(data.tracks, idx)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const info = `${track.title} - ${track.artists.join(" / ")}`;
                    openContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      title: track.title,
                      subtitle: track.artists.join(" / "),
                      items: [
                        { label: "立即播放", icon: Play, onSelect: () => onPlayTracks(data.tracks, idx) },
                        {
                          label: isLiked ? "取消红心喜欢" : "红心喜欢",
                          icon: Heart,
                          onSelect: () => onToggleLike(track),
                        },
                        ...(!isDownloaded && onDownloadTrack
                          ? [{ label: "下载到本地", icon: ArrowDownCircle, onSelect: () => onDownloadTrack(track) }]
                          : []),
                        {
                          label: "复制歌名与歌手",
                          icon: Copy,
                          onSelect: () =>
                            void navigator.clipboard
                              ?.writeText(info)
                              .then(() => pushToast(`已复制：${info}`))
                              .catch(() => {}),
                        },
                      ],
                    });
                  }}
                  className={
                    "group flex cursor-pointer items-center gap-3 rounded-2xl p-2.5 " +
                    "transition hover:bg-white/[0.07]"
                  }
                >
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                    {track.cover_url ? (
                      <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-500">
                        <Disc3 className="h-5 w-5" />
                      </div>
                    )}
                    <div
                      className={
                        "absolute inset-0 hidden items-center justify-center bg-black/45 " +
                        "text-white group-hover:flex"
                      }
                    >
                      <Play className="h-4 w-4" fill="currentColor" />
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-zinc-100">{track.title}</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                      {isDownloaded && (
                        <span
                          title="已下载到本地"
                          className={
                            "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center " +
                            "rounded-full bg-sky-500 text-white"
                          }
                        >
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}
                      <ArtistTextLink
                        artists={track.artists}
                        artistIds={track.artist_ids}
                        className="hover:text-sky-400"
                        onSelectArtist={onOpenArtist}
                      />
                    </div>
                  </div>

                  <div className="hidden shrink-0 items-center gap-1 group-hover:flex">
                    {!isDownloaded && onDownloadTrack && (
                      <button
                        type="button"
                        title="下载到本地"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDownloadTrack(track);
                        }}
                        className={
                          "flex h-7 w-7 items-center justify-center rounded-full " +
                          "text-zinc-400 hover:bg-white/[0.12] hover:text-white"
                        }
                      >
                        <ArrowDownCircle className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      title={isLiked ? "取消红心" : "喜欢"}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLike(track);
                      }}
                      className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/[0.12] ${
                        isLiked ? "text-rose-500" : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Heart className="h-3.5 w-3.5" fill={isLiked ? "currentColor" : "none"} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {data.playlists.length > 0 && (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => onSwitchTab("playlist")}
            className="flex items-center gap-1 text-base font-bold text-zinc-100 hover:text-sky-400"
          >
            <span>歌单</span>
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {data.playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => onOpenPlaylist(pl.id)}
                className="group flex flex-col text-left"
              >
                <div
                  className={
                    "relative mb-2 aspect-square w-full overflow-hidden rounded-2xl " +
                    "bg-white/[0.05] shadow-md"
                  }
                >
                  {pl.cover_url ? (
                    <img
                      src={pl.cover_url}
                      alt={pl.title}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-500">
                      <Disc3 className="h-9 w-9" />
                    </div>
                  )}
                </div>
                <div className="line-clamp-2 text-xs font-medium leading-snug text-zinc-200 group-hover:text-sky-400">
                  {pl.title}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {data.albums.length > 0 && (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => onSwitchTab("album")}
            className="flex items-center gap-1 text-base font-bold text-zinc-100 hover:text-sky-400"
          >
            <span>专辑</span>
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {data.albums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onOpenAlbum(alb.id)}
                className="group flex flex-col text-left"
              >
                <div
                  className={
                    "relative mb-2 aspect-square w-full overflow-hidden rounded-2xl " +
                    "bg-white/[0.05] shadow-md"
                  }
                >
                  {alb.cover_url ? (
                    <img
                      src={alb.cover_url}
                      alt={alb.title}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-500">
                      <Disc3 className="h-9 w-9" />
                    </div>
                  )}
                </div>
                <div className="truncate text-xs font-medium text-zinc-200 group-hover:text-sky-400">
                  {alb.title}
                </div>
                {alb.description && (
                  <div className="mt-0.5 truncate text-[11px] text-zinc-500">{alb.description}</div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
