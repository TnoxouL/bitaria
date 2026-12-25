import { useState } from "react";
import { Clock, Copy, Disc3, FolderOpen, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { usePluginManager } from "../plugins/registry";
import type { AuthSessionStatus, PlaylistSummary } from "../types";
import { openContextMenu } from "../ui/GlobalContextMenu";
import { ListSearchInput } from "../ui/ListSearchInput";
import { pushToast } from "../ui/ToastStack";
import { formatProviderLabel, isSupplementTrack } from "../utils/providerBadges";

interface PlaylistsGalleryViewProps {
  auth: AuthSessionStatus | null;
  playlists: PlaylistSummary[];
  onSelectPlaylist: (playlist: PlaylistSummary) => void;
  onPlayPlaylist: (playlist: PlaylistSummary) => void;
  onOpenRecent: () => void;
  onCreatePlaylist: () => void;
  onEditPlaylist: (playlist: PlaylistSummary) => void;
  onDeletePlaylist: (playlist: PlaylistSummary) => void;
}

export function PlaylistsGalleryView({
  auth,
  playlists,
  onSelectPlaylist,
  onPlayPlaylist,
  onOpenRecent,
  onCreatePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
}: PlaylistsGalleryViewProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [playlistQuery, setPlaylistQuery] = useState("");
  const userId = auth?.logged_in ? auth.user_id : null;
  const isMergedLiked = (pl: PlaylistSummary) => pl.id === "bitaria:merged-liked";
  const normalizedQuery = playlistQuery.trim().toLowerCase();
  const filteredPlaylists = normalizedQuery
    ? playlists.filter((pl) => {
        const hay = `${pl.title} ${pl.creator_name ?? ""}`.toLowerCase();
        return hay.includes(normalizedQuery);
      })
    : playlists;
  const owned = filteredPlaylists.filter(
    (pl) => isMergedLiked(pl) || (userId !== null && pl.creator_id === userId),
  );
  const subscribed = filteredPlaylists.filter(
    (pl) => !isMergedLiked(pl) && (userId === null || pl.creator_id !== userId),
  );

  function renderGrid(list: PlaylistSummary[], allowManage: boolean) {
    return (
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
        {list.map((pl) => (
          <div
            key={pl.id}
            onClick={() => onSelectPlaylist(pl)}
            onContextMenu={(e) => {
              e.preventDefault();
              openContextMenu({
                x: e.clientX,
                y: e.clientY,
                title: pl.title,
                subtitle: `${pl.track_count} 首曲目`,
                items: [
                  { label: "直接播放歌单", icon: Play, onSelect: () => onPlayPlaylist(pl) },
                  { label: "打开歌单详情", icon: FolderOpen, onSelect: () => onSelectPlaylist(pl) },
                  ...(allowManage
                    ? [
                        { label: "编辑歌单信息", icon: Pencil, onSelect: () => onEditPlaylist(pl) },
                        { label: "删除歌单", icon: Trash2, danger: true, onSelect: () => onDeletePlaylist(pl) },
                      ]
                    : []),
                  {
                    label: "复制歌单名称",
                    icon: Copy,
                    onSelect: () =>
                      void navigator.clipboard
                        ?.writeText(pl.title)
                        .then(() => pushToast(`已复制：${pl.title}`))
                        .catch(() => {}),
                  },
                ],
              });
            }}
            className={
              "group -m-2 cursor-pointer rounded-2xl p-2 transition duration-300 " +
              "hover:bg-white/[0.06] hover:shadow-lg"
            }
          >
            <div className="relative pr-5">
              <div
                className={
                  "pointer-events-none absolute right-0 top-1/2 aspect-square w-[78%] -translate-y-1/2 " +
                  "rounded-full transition duration-500 group-hover:translate-x-2 " +
                  (isLight
                    ? "bg-[radial-gradient(circle,#262422_0%,#0b0a09_45%,#1c1a18_65%,#090909_100%)] " +
                      "shadow-xl ring-1 ring-black/15"
                    : "bg-[radial-gradient(circle,#ffffff_0%,#e4e4e7_38%,#f4f4f5_60%,#d4d4d8_82%,#a1a1aa_100%)] " +
                      "shadow-[0_10px_28px_rgba(255,255,255,0.16)] ring-1 ring-white/45")
                }
              >
                <div
                  className={
                    "absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full " +
                    (isLight ? "bg-amber-300/35 ring-2 ring-zinc-950" : "bg-zinc-900/80 ring-2 ring-white/80")
                  }
                />
              </div>

              <div
                className={
                  "relative z-10 aspect-square w-full overflow-hidden rounded-2xl " +
                  "bg-zinc-900 shadow-2xl ring-1 ring-white/12"
                }
              >
                {pl.cover_url ? (
                  <img
                    src={pl.cover_url}
                    alt={pl.title}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div
                    className={
                      "flex h-full w-full items-center justify-center " +
                      "bg-gradient-to-br from-zinc-800 to-zinc-950"
                    }
                  >
                    <Disc3 className="h-12 w-12 text-zinc-600" />
                  </div>
                )}

                <div
                  className={
                    "preserve-light-text absolute inset-0 flex items-end justify-between bg-gradient-to-t " +
                    "from-black/75 via-transparent to-transparent p-3 opacity-0 transition group-hover:opacity-100"
                  }
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayPlaylist(pl);
                    }}
                    className={
                      "flex h-9 w-9 items-center justify-center rounded-full " +
                      "bg-white text-zinc-950 shadow-lg transition hover:scale-105"
                    }
                    title="直接播放该歌单"
                  >
                    <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
                  </button>
                  {allowManage && !isMergedLiked(pl) && pl.provider_id !== "qqmusic" && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditPlaylist(pl);
                        }}
                        className={
                          "flex h-8 w-8 items-center justify-center rounded-full bg-black/60 " +
                          "text-zinc-200 hover:bg-white hover:text-zinc-950"
                        }
                        title="编辑歌单"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePlaylist(pl);
                        }}
                        className={
                          "flex h-8 w-8 items-center justify-center rounded-full bg-black/60 " +
                          "text-zinc-200 hover:bg-rose-500 hover:text-white"
                        }
                        title="删除歌单"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5 truncate text-sm font-semibold text-white">
              <span className="truncate">{pl.title}</span>
              {isMergedLiked(pl) ? (
                <span className="shrink-0 rounded border border-sky-400/25 px-1 py-0.5 text-[10px] text-sky-300">
                  跨平台
                </span>
              ) : isSupplementTrack(pl.provider_id) ? (
                <span className="shrink-0 rounded border border-white/10 px-1 py-0.5 text-[10px] text-zinc-400">
                  {formatProviderLabel(pl.provider_id)}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 text-xs text-zinc-500">{pl.track_count} 首曲目</div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-5xl space-y-9">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
              PLAYLISTS · VINYL SHELF
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">我的唱片架</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {playlists.length > 0 && (
              <ListSearchInput
                value={playlistQuery}
                onChange={setPlaylistQuery}
                placeholder="筛选歌单..."
                matchedCount={filteredPlaylists.length}
                totalCount={playlists.length}
              />
            )}
            <button
              type="button"
              onClick={onOpenRecent}
              className={
                "flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-2 text-xs " +
                "font-medium text-zinc-200 transition hover:bg-white/[0.15]"
              }
            >
              <Clock className="h-3.5 w-3.5" />
              <span>最近播放</span>
            </button>
            {auth?.logged_in && (
              <button
                type="button"
                onClick={onCreatePlaylist}
                className={
                  "flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs " +
                  "font-semibold text-zinc-950 transition hover:bg-zinc-200"
                }
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建歌单</span>
              </button>
            )}
          </div>
        </div>

        {playlists.length === 0 ? (
          <div className="rounded-3xl bg-white/[0.03] px-8 py-16 text-center text-sm text-zinc-500">
            {auth?.logged_in ? "你还没有创建或收藏歌单，点击右上角新建一个吧" : "请先登录账号以同步你的唱片架与歌单"}
          </div>
        ) : (
          <>
            {owned.length > 0 && (
              <section>
                <h2 className="mb-5 text-base font-semibold text-zinc-200">
                  我创建的歌单 ({owned.length})
                </h2>
                {renderGrid(owned, true)}
              </section>
            )}

            {subscribed.length > 0 && (
              <section>
                <h2 className="mb-5 text-base font-semibold text-zinc-200">
                  收藏的歌单 ({subscribed.length})
                </h2>
                {renderGrid(subscribed, false)}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
