import type { AuthSessionStatus, PlaylistSummary } from "../types";
import {
  ClockIcon,
  CloudIcon,
  CompassIcon,
  DiscIcon,
  EditIcon,
  FolderIcon,
  MusicNoteIcon,
  PlusIcon,
  RadioIcon,
  SearchIcon,
  SettingsIcon,
  SparkleIcon,
  TrashIcon,
  TrophyIcon,
} from "./Icons";

export type NavView =
  | "home"
  | "daily"
  | "recommend"
  | "toplists"
  | "search"
  | "roaming"
  | "fm"
  | "podcast"
  | "recent"
  | "cloud"
  | "playlists"
  | "local"
  | "downloads"
  | "settings"
  | "playlist_detail";

interface SidebarProps {
  activeView: NavView;
  activePlaylistId: string | null;
  auth: AuthSessionStatus | null;
  playlists: PlaylistSummary[];
  onSelectView: (view: Exclude<NavView, "playlist_detail">) => void;
  onSelectPlaylist: (playlist: PlaylistSummary) => void;
  onCreatePlaylist: () => void;
  onEditPlaylist: (playlist: PlaylistSummary) => void;
  onDeletePlaylist: (playlist: PlaylistSummary) => void;
}

export function Sidebar({
  activeView,
  activePlaylistId,
  auth,
  playlists,
  onSelectView,
  onSelectPlaylist,
  onCreatePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
}: SidebarProps) {
  const userId = auth?.logged_in ? auth.user_id : null;
  const ownedPlaylists =
    userId !== null ? playlists.filter((pl) => pl.creator_id === userId) : [];
  const subscribedPlaylists =
    userId !== null ? playlists.filter((pl) => pl.creator_id !== userId) : playlists;

  const discoverItems: Array<{
    id: Exclude<NavView, "playlist_detail">;
    label: string;
    icon: typeof SparkleIcon;
  }> = [
    { id: "daily", label: "每日推荐", icon: SparkleIcon },
    { id: "recommend", label: "推荐歌单", icon: CompassIcon },
    { id: "toplists", label: "官方排行榜", icon: TrophyIcon },
    { id: "search", label: "探索搜索", icon: SearchIcon },
  ];

  const radioItems: Array<{
    id: Exclude<NavView, "playlist_detail">;
    label: string;
    icon: typeof RadioIcon;
  }> = [
    { id: "roaming", label: "私人漫游", icon: DiscIcon },
    { id: "fm", label: "私人 FM", icon: RadioIcon },
    { id: "podcast", label: "播客电台", icon: MusicNoteIcon },
  ];

  const libraryItems: Array<{
    id: Exclude<NavView, "playlist_detail">;
    label: string;
    icon: typeof FolderIcon;
  }> = [
    { id: "recent", label: "最近播放", icon: ClockIcon },
    { id: "cloud", label: "音乐云盘", icon: CloudIcon },
    { id: "local", label: "本地音乐", icon: FolderIcon },
    { id: "settings", label: "设置", icon: SettingsIcon },
  ];

  function renderNavGroup(
    title: string,
    items: Array<{
      id: Exclude<NavView, "playlist_detail">;
      label: string;
      icon: typeof SparkleIcon;
    }>,
  ) {
    return (
      <div className="mb-4">
        <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          {title}
        </div>
        <div className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  isActive
                    ? "bg-sky-500/15 font-medium text-sky-300 ring-1 ring-sky-500/25"
                    : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                }`}
              >
                <Icon size={15} className={isActive ? "text-sky-400" : "text-zinc-500"} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  function renderPlaylistRow(pl: PlaylistSummary, isOwned: boolean) {
    const isActive = activeView === "playlist_detail" && activePlaylistId === pl.id;
    return (
      <div
        key={pl.id}
        className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
          isActive
            ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/25"
            : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectPlaylist(pl)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {pl.cover_url ? (
            <img src={pl.cover_url} alt="" className="h-5 w-5 shrink-0 rounded object-cover" />
          ) : (
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-zinc-800 text-zinc-500">
              <MusicNoteIcon size={11} />
            </div>
          )}
          <span className="min-w-0 flex-1 truncate">{pl.title}</span>
        </button>

        {isOwned && (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
            <button
              type="button"
              title="编辑歌单"
              onClick={() => onEditPlaylist(pl)}
              className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            >
              <EditIcon size={12} />
            </button>
            <button
              type="button"
              title="删除歌单"
              onClick={() => onDeletePlaylist(pl)}
              className="rounded p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
            >
              <TrashIcon size={12} />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-white/8 bg-[#0b0b0e]">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {renderNavGroup("发现与推荐", discoverItems)}
        {renderNavGroup("私人漫游 / 电台", radioItems)}
        {renderNavGroup("我的曲库", libraryItems)}

        <div className="mt-2 border-t border-white/8 pt-3">
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              自建歌单 ({ownedPlaylists.length})
            </span>
            <button
              type="button"
              title="新建歌单"
              onClick={onCreatePlaylist}
              className={
                "flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] " +
                "text-sky-400 transition hover:bg-sky-500/15"
              }
            >
              <PlusIcon size={12} />
              <span>新建</span>
            </button>
          </div>

          {ownedPlaylists.length > 0 ? (
            <div className="space-y-0.5">
              {ownedPlaylists.map((pl) => renderPlaylistRow(pl, true))}
            </div>
          ) : (
            <div className="px-2.5 py-1 text-[11px] text-zinc-600">
              {auth?.logged_in ? "暂无自建歌单" : "登录后显示自建歌单"}
            </div>
          )}
        </div>

        <div className="mt-4">
          <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            收藏歌单 ({subscribedPlaylists.length})
          </div>
          {subscribedPlaylists.length > 0 ? (
            <div className="space-y-0.5">
              {subscribedPlaylists.map((pl) => renderPlaylistRow(pl, false))}
            </div>
          ) : (
            <div className="px-2.5 py-1 text-[11px] text-zinc-600">暂无收藏歌单</div>
          )}
        </div>
      </div>
    </aside>
  );
}
