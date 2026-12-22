import { useState } from "react";
import { bitariaApi } from "../api";
import type {
  AlbumSummary,
  ArtistSummary,
  PlayableItem,
  PlaylistSummary,
  SearchCategory,
  TrackSummary,
} from "../types";
import type { CommentTarget } from "./CommentsPanel";

type LibraryTab =
  | "search"
  | "playlists"
  | "recommend"
  | "toplists"
  | "daily"
  | "roaming"
  | "fm"
  | "recent"
  | "cloud"
  | "podcast"
  | "local";

interface LibraryPanelProps {
  likedIds: Set<string>;
  onToggleLike: (track: TrackSummary) => void;
  onOpenComments: (target: CommentTarget) => void;
  onPlayTracks: (tracks: TrackSummary[], startIndex: number) => void;
  onPlayLocalFile: (path: string) => void;
  onEnqueueItem: (item: PlayableItem) => void;
  onNotice: (msg: string) => void;
}

function formatDuration(ms: number | null): string {
  if (ms === null || ms <= 0) {
    return "--:--";
  }
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

export function LibraryPanel({
  likedIds,
  onToggleLike,
  onOpenComments,
  onPlayTracks,
  onPlayLocalFile,
  onEnqueueItem,
  onNotice,
}: LibraryPanelProps) {
  const [tab, setTab] = useState<LibraryTab>("search");
  const [keywords, setKeywords] = useState<string>("");
  const [searchCategory, setSearchCategory] = useState<SearchCategory>("track");
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [activeArtist, setActiveArtist] = useState<ArtistSummary | null>(null);
  const [activePlaylist, setActivePlaylist] = useState<PlaylistSummary | null>(null);
  const [playlistSubscribed, setPlaylistSubscribed] = useState<boolean>(false);
  const [activeHeader, setActiveHeader] = useState<string>("搜索结果");
  const [radioIdInput, setRadioIdInput] = useState<string>("");
  const [localPathInput, setLocalPathInput] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  function clearDetailContext() {
    setAlbums([]);
    setActiveArtist(null);
    setActivePlaylist(null);
  }

  async function runSearch() {
    if (keywords.trim() === "") {
      return;
    }
    setLoading(true);
    clearDetailContext();
    try {
      const page = await bitariaApi.searchCatalog(keywords.trim(), searchCategory, 30, 0);
      setTracks(page.tracks);
      setPlaylists(page.playlists);
      setActiveHeader(`搜索 "${keywords.trim()}" (${page.total})`);
    } catch (err: unknown) {
      onNotice(`搜索失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadTab(nextTab: LibraryTab) {
    setTab(nextTab);
    clearDetailContext();
    if (nextTab === "search" || nextTab === "local") {
      return;
    }
    setLoading(true);
    try {
      if (nextTab === "playlists") {
        const list = await bitariaApi.userPlaylists(null, 50, 0);
        setPlaylists(list);
        setTracks([]);
        setActiveHeader(`我的歌单 (${list.length})`);
      } else if (nextTab === "recommend") {
        const list = await bitariaApi.recommendPlaylists();
        setPlaylists(list);
        setTracks([]);
        setActiveHeader(`每日推荐歌单 (${list.length})`);
      } else if (nextTab === "toplists") {
        const list = await bitariaApi.toplists();
        setPlaylists(list);
        setTracks([]);
        setActiveHeader(`官方排行榜 (${list.length})`);
      } else if (nextTab === "daily") {
        const list = await bitariaApi.dailyRecommend();
        setTracks(list);
        setPlaylists([]);
        setActiveHeader(`每日推荐歌曲 (${list.length})`);
      } else if (nextTab === "roaming") {
        const list = await bitariaApi.personalRoaming();
        setTracks(list);
        setPlaylists([]);
        setActiveHeader(`私人漫游 / AI DJ (${list.length})`);
      } else if (nextTab === "fm") {
        const list = await bitariaApi.personalFm();
        setTracks(list);
        setPlaylists([]);
        setActiveHeader(`私人 FM (${list.length})`);
      } else if (nextTab === "recent") {
        const list = await bitariaApi.recentTracks(100);
        setTracks(list);
        setPlaylists([]);
        setActiveHeader(`最近播放 (${list.length})`);
      } else if (nextTab === "cloud") {
        const page = await bitariaApi.cloudTracks(50, 0);
        setTracks(page.tracks);
        setPlaylists([]);
        setActiveHeader(`私人音乐云盘 (${page.total})`);
      } else if (nextTab === "podcast") {
        const list = await bitariaApi.subscribedPodcasts(30, 0);
        setPlaylists(list);
        setTracks([]);
        setActiveHeader(`已订阅播客电台 (${list.length})`);
      }
    } catch (err: unknown) {
      onNotice(`加载列表失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function openArtistDetail(artistId: string) {
    setLoading(true);
    clearDetailContext();
    try {
      const detail = await bitariaApi.artistDetail(artistId, 30);
      setActiveArtist(detail.artist);
      setTracks(detail.hot_tracks);
      setAlbums(detail.albums);
      setPlaylists([]);
      setActiveHeader(
        `歌手: ${detail.artist.name} (热门 ${detail.hot_tracks.length} 首 / 专辑 ${detail.albums.length})`,
      );
    } catch (err: unknown) {
      onNotice(`加载歌手详情失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function openAlbumDetail(albumId: string) {
    setLoading(true);
    clearDetailContext();
    try {
      const detail = await bitariaApi.albumDetail(albumId);
      setTracks(detail.tracks);
      setPlaylists([]);
      setActiveHeader(`专辑: ${detail.summary.title} (${detail.tracks.length} 首)`);
    } catch (err: unknown) {
      onNotice(`加载专辑详情失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function openCard(pl: PlaylistSummary) {
    if (tab === "search" && searchCategory === "artist") {
      await openArtistDetail(pl.id);
      return;
    }
    if (tab === "search" && searchCategory === "album") {
      await openAlbumDetail(pl.id);
      return;
    }
    setLoading(true);
    clearDetailContext();
    try {
      if (tab === "podcast" || (tab === "search" && searchCategory === "podcast")) {
        const episodes = await bitariaApi.podcastEpisodes(pl.id, 50, 0);
        setTracks(episodes);
        setActiveHeader(`播客节目: ${pl.title} (${episodes.length})`);
      } else {
        const detail = await bitariaApi.playlistDetail(pl.id);
        setTracks(detail.tracks);
        setActivePlaylist(detail.summary);
        setPlaylistSubscribed(tab === "playlists");
        setActiveHeader(`歌单: ${detail.summary.title} (${detail.tracks.length} 首)`);
      }
    } catch (err: unknown) {
      onNotice(`打开歌单/播客失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function togglePlaylistSubscribe() {
    if (activePlaylist === null) {
      return;
    }
    const next = !playlistSubscribed;
    try {
      await bitariaApi.playlistSubscribe(activePlaylist.id, next);
      setPlaylistSubscribed(next);
      onNotice(next ? `已收藏歌单: ${activePlaylist.title}` : `已取消收藏: ${activePlaylist.title}`);
    } catch (err: unknown) {
      onNotice(`歌单收藏操作失败: ${String(err)}`);
    }
  }

  async function startIntelligenceMode(track: TrackSummary) {
    if (activePlaylist === null) {
      return;
    }
    setLoading(true);
    try {
      const list = await bitariaApi.intelligenceList(track.id, activePlaylist.id, track.id, 1);
      if (list.length === 0) {
        onNotice("心动模式未返回推荐曲目");
        return;
      }
      setTracks(list);
      setActiveHeader(`心动模式: ${track.title} (${list.length} 首)`);
      onPlayTracks(list, 0);
    } catch (err: unknown) {
      onNotice(`开启心动模式失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadPodcastById() {
    if (radioIdInput.trim() === "") {
      return;
    }
    setLoading(true);
    clearDetailContext();
    try {
      const episodes = await bitariaApi.podcastEpisodes(radioIdInput.trim(), 50, 0);
      setTracks(episodes);
      setPlaylists([]);
      setActiveHeader(`播客电台 ${radioIdInput.trim()} (${episodes.length} 期)`);
    } catch (err: unknown) {
      onNotice(`加载播客失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handlePickLocal() {
    try {
      const picked = await bitariaApi.pickLocalAudioFile();
      if (picked !== null) {
        setLocalPathInput(picked);
      }
    } catch (err: unknown) {
      onNotice(`打开文件选择器失败: ${String(err)}`);
    }
  }

  const tabs: Array<{ id: LibraryTab; label: string }> = [
    { id: "search", label: "搜索" },
    { id: "playlists", label: "我的歌单" },
    { id: "recommend", label: "推荐歌单" },
    { id: "toplists", label: "排行榜" },
    { id: "daily", label: "每日推荐" },
    { id: "roaming", label: "私人漫游" },
    { id: "fm", label: "私人 FM" },
    { id: "recent", label: "最近播放" },
    { id: "cloud", label: "音乐云盘" },
    { id: "podcast", label: "播客电台" },
    { id: "local", label: "本地 / NCM" },
  ];

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden text-xs">
      <div className="flex flex-wrap gap-1 border-b border-zinc-800 bg-zinc-900/40 px-3 py-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => void loadTab(item.id)}
            className={`rounded px-2.5 py-1 ${
              tab === item.id
                ? "bg-sky-700 font-medium text-white"
                : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "search" && (
        <div className="flex gap-2 border-b border-zinc-800 px-3 py-2">
          <select
            value={searchCategory}
            onChange={(e) => setSearchCategory(e.target.value as SearchCategory)}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
          >
            <option value="track">单曲</option>
            <option value="playlist">歌单</option>
            <option value="podcast">播客电台</option>
            <option value="album">专辑</option>
            <option value="artist">歌手</option>
          </select>
          <input
            type="text"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void runSearch();
              }
            }}
            placeholder="输入关键词回车搜索..."
            className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSearch()}
            className="rounded bg-sky-700 px-3 py-1 font-medium text-white hover:bg-sky-600"
          >
            搜索
          </button>
        </div>
      )}

      {tab === "podcast" && (
        <div className="flex gap-2 border-b border-zinc-800 px-3 py-2">
          <input
            type="text"
            value={radioIdInput}
            onChange={(e) => setRadioIdInput(e.target.value)}
            placeholder="可选：手动输入播客电台 radio_id..."
            className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPodcastById()}
            className="rounded bg-sky-700 px-3 py-1 font-medium text-white hover:bg-sky-600"
          >
            按 ID 加载
          </button>
        </div>
      )}

      {tab === "local" && (
        <div className="flex flex-col gap-2 border-b border-zinc-800 px-3 py-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={localPathInput}
              onChange={(e) => setLocalPathInput(e.target.value)}
              placeholder="输入或选择本地 .flac / .wav / .ncm 文件绝对路径..."
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
            />
            <button
              type="button"
              onClick={() => void handlePickLocal()}
              className="rounded border border-zinc-700 px-3 py-1 hover:bg-zinc-800"
            >
              浏览文件
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (localPathInput.trim() !== "") {
                  onPlayLocalFile(localPathInput.trim());
                }
              }}
              className="rounded bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-600"
            >
              立即播放本地文件 / NCM
            </button>
            <button
              type="button"
              onClick={() => {
                const p = localPathInput.trim();
                if (p !== "") {
                  onEnqueueItem({ source_type: "local_file", path: p, title: null });
                }
              }}
              className="rounded border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800"
            >
              追加到播放队列
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-b border-zinc-900 px-3 py-1.5 text-zinc-400">
        <span className="truncate">{loading ? "加载中..." : activeHeader}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          {activePlaylist !== null && (
            <>
              <button
                type="button"
                onClick={() => void togglePlaylistSubscribe()}
                className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-200 hover:bg-zinc-800"
              >
                {playlistSubscribed ? "取消收藏歌单" : "收藏歌单"}
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenComments({
                    resourceType: "playlist",
                    resourceId: activePlaylist.id,
                    title: activePlaylist.title,
                  })
                }
                className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-200 hover:bg-zinc-800"
              >
                歌单评论
              </button>
            </>
          )}
          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTracks(tracks, 0)}
              className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-200 hover:bg-zinc-800"
            >
              播放全部 ({tracks.length})
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {activeArtist !== null && activeArtist.brief_desc !== null && (
          <div className="mb-3 rounded border border-zinc-800 bg-zinc-900/60 p-2 text-[11px] text-zinc-300">
            {activeArtist.brief_desc}
          </div>
        )}

        {albums.length > 0 && (
          <div className="mb-3">
            <div className="mb-1 text-[11px] font-medium text-zinc-400">歌手专辑</div>
            <div className="grid grid-cols-2 gap-1.5">
              {albums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => void openAlbumDetail(alb.id)}
                  className={
                    "flex items-center justify-between rounded border border-zinc-800 " +
                    "bg-zinc-900/70 px-2.5 py-2 text-left hover:border-sky-700"
                  }
                >
                  <span className="truncate font-medium text-zinc-200">{alb.title}</span>
                  <span className="ml-2 shrink-0 text-zinc-400">{alb.track_count} 首</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {playlists.length > 0 && (
          <div className="mb-3 grid grid-cols-2 gap-1.5">
            {playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => void openCard(pl)}
                className={
                  "flex items-center justify-between rounded border border-zinc-800 " +
                  "bg-zinc-900/70 px-2.5 py-2 text-left hover:border-sky-700"
                }
              >
                <span className="truncate font-medium text-zinc-200">{pl.title}</span>
                <span className="ml-2 shrink-0 text-zinc-400">{pl.track_count} 首</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col divide-y divide-zinc-900">
          {tracks.map((track, idx) => {
            const isLiked = likedIds.has(track.id);
            const firstArtistId = track.artist_ids[0] ?? null;
            return (
              <div
                key={`${track.id}-${idx}`}
                className="flex items-center justify-between gap-2 py-1.5 hover:bg-zinc-900/60"
              >
                <button
                  type="button"
                  title={isLiked ? "取消喜欢" : "红心喜欢"}
                  onClick={() => onToggleLike(track)}
                  className={`shrink-0 px-1 text-sm ${
                    isLiked ? "text-rose-500" : "text-zinc-600 hover:text-rose-400"
                  }`}
                >
                  {isLiked ? "♥" : "♡"}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-100">
                    {track.title}
                    {track.is_cloud && (
                      <span className="ml-1.5 rounded bg-sky-950 px-1 text-[10px] text-sky-300">
                        云盘
                      </span>
                    )}
                    {track.is_podcast && (
                      <span className="ml-1.5 rounded bg-amber-950 px-1 text-[10px] text-amber-300">
                        播客
                      </span>
                    )}
                  </div>
                  <div className="truncate text-zinc-400">
                    {firstArtistId !== null ? (
                      <button
                        type="button"
                        onClick={() => void openArtistDetail(firstArtistId)}
                        className="hover:text-sky-400 hover:underline"
                      >
                        {track.artists.join(" / ") || "未知艺人"}
                      </button>
                    ) : (
                      <span>{track.artists.join(" / ") || "未知艺人"}</span>
                    )}
                    <span> — </span>
                    {track.album_id !== null ? (
                      <button
                        type="button"
                        onClick={() => void openAlbumDetail(track.album_id as string)}
                        className="hover:text-sky-400 hover:underline"
                      >
                        {track.album || "未知专辑"}
                      </button>
                    ) : (
                      <span>{track.album || "未知专辑"}</span>
                    )}
                  </div>
                </div>
                <span className="shrink-0 font-mono text-zinc-500">
                  {formatDuration(track.duration_ms)}
                </span>
                <button
                  type="button"
                  onClick={() => onPlayTracks(tracks, idx)}
                  className="rounded bg-zinc-800 px-2 py-1 text-zinc-100 hover:bg-sky-700"
                >
                  播放
                </button>
                {activePlaylist !== null && (
                  <button
                    type="button"
                    onClick={() => void startIntelligenceMode(track)}
                    className="rounded border border-rose-800/80 px-1.5 py-1 text-rose-300 hover:bg-rose-950"
                  >
                    心动
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    onOpenComments({
                      resourceType: track.is_podcast ? "podcast" : "track",
                      resourceId: track.id,
                      title: track.title,
                    })
                  }
                  className="rounded border border-zinc-700 px-1.5 py-1 text-zinc-300 hover:bg-zinc-800"
                >
                  评论
                </button>
                <button
                  type="button"
                  onClick={() => onEnqueueItem({ source_type: "provider_track", track })}
                  className="rounded border border-zinc-700 px-1.5 py-1 text-zinc-300 hover:bg-zinc-800"
                >
                  +队列
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
