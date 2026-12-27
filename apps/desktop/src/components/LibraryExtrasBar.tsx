import { useState } from "react";
import {
  CheckSquare,
  Disc3,
  Download,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Play,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import type { AlbumSummary, ArtistSummary, TrackSummary } from "../types";

interface PlayRecordEntry {
  play_count: number;
  score: number;
  track: TrackSummary;
}

export function EntitySubscribeButton({
  kind,
  entityId,
  onNotice,
}: {
  kind: "album" | "artist";
  entityId: string;
  onNotice: (msg: string) => void;
}) {
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (busy) return;
    const next = !subscribed;
    setBusy(true);
    try {
      const action = kind === "album" ? "album.subscribe" : "artist.subscribe";
      const payload =
        kind === "album"
          ? { album_id: entityId, subscribe: next }
          : { artist_id: entityId, subscribe: next };
      await bitariaApi.providerInvokeExtension("netease", action, payload);
      setSubscribed(next);
      onNotice(
        kind === "album"
          ? next
            ? "已收藏专辑"
            : "已取消收藏专辑"
          : next
            ? "已关注歌手"
            : "已取消关注歌手",
      );
    } catch (err) {
      onNotice(`操作失败：${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void toggle()}
      className={
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition " +
        (subscribed
          ? "bg-white/[0.1] text-white hover:bg-white/[0.16]"
          : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]")
      }
    >
      {kind === "album" ? (
        <Heart className={`h-3.5 w-3.5 ${subscribed ? "fill-rose-400 text-rose-400" : ""}`} />
      ) : subscribed ? (
        <UserCheck className="h-3.5 w-3.5" />
      ) : (
        <UserPlus className="h-3.5 w-3.5" />
      )}
      <span>
        {kind === "album" ? (subscribed ? "已收藏专辑" : "收藏专辑") : subscribed ? "已关注歌手" : "关注歌手"}
      </span>
    </button>
  );
}

export function TrackBatchActionBar({
  totalCount,
  selectedTracks,
  isCloud,
  isOwnedPlaylist,
  allSelected,
  onToggleSelectAll,
  onBatchEnqueue,
  onBatchDownload,
  onBatchDeleteCloud,
  onBatchMatchCloud,
  onBatchRemovePlaylist,
  onExit,
}: {
  totalCount: number;
  selectedTracks: TrackSummary[];
  isCloud: boolean;
  isOwnedPlaylist: boolean;
  allSelected: boolean;
  onToggleSelectAll: () => void;
  onBatchEnqueue: () => void;
  onBatchDownload?: () => void;
  onBatchDeleteCloud?: () => Promise<void>;
  onBatchMatchCloud?: (cloudTrack: TrackSummary, targetId: string) => Promise<void>;
  onBatchRemovePlaylist?: () => Promise<void>;
  onExit: () => void;
}) {
  const [confirmDanger, setConfirmDanger] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const count = selectedTracks.length;

  async function runDanger() {
    if (busy || count === 0) return;
    setBusy(true);
    try {
      if (isCloud && onBatchDeleteCloud) {
        await onBatchDeleteCloud();
      } else if (isOwnedPlaylist && onBatchRemovePlaylist) {
        await onBatchRemovePlaylist();
      }
      setConfirmDanger(false);
    } finally {
      setBusy(false);
    }
  }

  async function runMatch() {
    if (busy || count !== 1 || !onBatchMatchCloud || targetId.trim() === "") return;
    setBusy(true);
    try {
      await onBatchMatchCloud(selectedTracks[0], targetId.trim());
      setTargetId("");
      setMatchOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-2 rounded-xl " +
        "border border-white/10 bg-white/[0.04] px-3 py-2 text-xs"
      }
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSelectAll}
          className="inline-flex cursor-pointer items-center gap-1.5 text-zinc-200 hover:text-white"
        >
          {allSelected ? (
            <CheckSquare className="h-4 w-4 text-[var(--ba-accent)]" />
          ) : (
            <Square className="h-4 w-4 text-zinc-400" />
          )}
          <span>{allSelected ? "取消全选" : "全选"}</span>
        </button>
        <span className="tabular-nums text-zinc-400">
          已选 {count} / {totalCount} 首
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={count === 0 || busy}
          onClick={onBatchEnqueue}
          className={
            "inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.08] " +
            "px-3 py-1 text-zinc-200 hover:bg-white/[0.15] disabled:opacity-35"
          }
        >
          <ListPlus className="h-3.5 w-3.5" />
          <span>加入队列</span>
        </button>
        {onBatchDownload && (
          <button
            type="button"
            disabled={count === 0 || busy}
            onClick={onBatchDownload}
            className={
              "inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.08] " +
              "px-3 py-1 text-zinc-200 hover:bg-white/[0.15] disabled:opacity-35"
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>批量下载</span>
          </button>
        )}
        {isCloud && onBatchMatchCloud && (
          matchOpen && count === 1 ? (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void runMatch()}
                placeholder="输入官方歌曲 ID..."
                className={
                  "w-36 rounded-full border border-white/15 bg-zinc-900 px-2.5 py-1 " +
                  "text-[11px] text-zinc-100 placeholder-zinc-500 outline-none"
                }
              />
              <button
                type="button"
                disabled={busy || targetId.trim() === ""}
                onClick={() => void runMatch()}
                className="ba-accent-solid cursor-pointer rounded-full px-2.5 py-1 text-[11px] disabled:opacity-40"
              >
                确认匹配
              </button>
              <button
                type="button"
                onClick={() => setMatchOpen(false)}
                className="cursor-pointer rounded-full p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={count !== 1 || busy}
              onClick={() => setMatchOpen(true)}
              title="选中单首云盘歌曲，输入官方 ID 匹配封面与歌词"
              className={
                "inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.08] " +
                "px-3 py-1 text-zinc-200 hover:bg-white/[0.15] disabled:opacity-35"
              }
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>匹配信息</span>
            </button>
          )
        )}
        {((isCloud && onBatchDeleteCloud) || (isOwnedPlaylist && onBatchRemovePlaylist)) && (
          confirmDanger ? (
            <button
              type="button"
              disabled={busy || count === 0}
              onClick={() => void runDanger()}
              className={
                "inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-500 " +
                "px-3 py-1 font-medium text-white hover:bg-rose-400 disabled:opacity-40"
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>确认{isCloud ? "删除" : "移出"} ({count})</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={count === 0 || busy}
              onClick={() => setConfirmDanger(true)}
              className={
                "inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 " +
                "px-3 py-1 text-rose-300 hover:bg-rose-500/25 disabled:opacity-35"
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{isCloud ? "批量删除" : "移出歌单"}</span>
            </button>
          )
        )}
        <button
          type="button"
          onClick={onExit}
          className={
            "cursor-pointer rounded-full bg-white/[0.06] px-3 py-1 " +
            "text-zinc-300 hover:bg-white/[0.14] hover:text-white"
          }
        >
          完成
        </button>
      </div>
    </div>
  );
}

export function PersonalHubDrawer({
  onPlayTracks,
  onOpenAlbum,
  onOpenArtist,
  onNotice,
}: {
  onPlayTracks: (tracks: TrackSummary[], startIndex: number) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist: (artistId: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [tab, setTab] = useState<"closed" | "rank_week" | "rank_all" | "albums" | "artists">("closed");
  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState<PlayRecordEntry[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [artists, setArtists] = useState<ArtistSummary[]>([]);

  async function openTab(next: "rank_week" | "rank_all" | "albums" | "artists") {
    if (tab === next) {
      setTab("closed");
      return;
    }
    setTab(next);
    setLoading(true);
    try {
      if (next === "rank_week" || next === "rank_all") {
        const res = (await bitariaApi.providerInvokeExtension("netease", "catalog.play_record", {
          type: next === "rank_week" ? 1 : 0,
        })) as { records?: PlayRecordEntry[] };
        setRecords(Array.isArray(res?.records) ? res.records.slice(0, 30) : []);
      } else if (next === "albums") {
        const res = (await bitariaApi.providerInvokeExtension("netease", "catalog.subscribed_albums", {
          limit: 40,
          offset: 0,
        })) as { albums?: AlbumSummary[] };
        setAlbums(Array.isArray(res?.albums) ? res.albums : []);
      } else {
        const res = (await bitariaApi.providerInvokeExtension("netease", "catalog.subscribed_artists", {
          limit: 40,
          offset: 0,
        })) as { artists?: ArtistSummary[] };
        setArtists(Array.isArray(res?.artists) ? res.artists : []);
      }
    } catch (err) {
      onNotice(`加载失败：${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => void openTab("rank_week")}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 transition ${
            tab === "rank_week" ? "ba-accent-solid font-medium" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
          }`}
        >
          <Trophy className="h-3.5 w-3.5" />
          <span>听歌周榜</span>
        </button>
        <button
          type="button"
          onClick={() => void openTab("rank_all")}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 transition ${
            tab === "rank_all" ? "ba-accent-solid font-medium" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>听歌总榜</span>
        </button>
        <button
          type="button"
          onClick={() => void openTab("albums")}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 transition ${
            tab === "albums" ? "ba-accent-solid font-medium" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
          }`}
        >
          <Disc3 className="h-3.5 w-3.5" />
          <span>收藏专辑</span>
        </button>
        <button
          type="button"
          onClick={() => void openTab("artists")}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 transition ${
            tab === "artists" ? "ba-accent-solid font-medium" : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>关注歌手</span>
        </button>
      </div>

      {tab !== "closed" && (
        <div className="mt-3 rounded-2xl border border-white/8 bg-white/[0.025] p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在加载...</span>
            </div>
          ) : tab === "rank_week" || tab === "rank_all" ? (
            records.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">暂无听歌排行记录</div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {records.map((entry, idx) => (
                  <button
                    key={`${entry.track.id}-${idx}`}
                    type="button"
                    onClick={() =>
                      onPlayTracks(
                        records.map((r) => r.track),
                        idx,
                      )
                    }
                    className="flex w-full items-center gap-3 px-2 py-2 text-left text-xs hover:bg-white/[0.05]"
                  >
                    <span className="w-5 text-right font-mono text-zinc-500">{idx + 1}</span>
                    <Play className="h-3 w-3 shrink-0 text-zinc-500" />
                    <span className="min-w-0 flex-1 truncate font-medium text-zinc-100">{entry.track.title}</span>
                    <span className="max-w-[160px] truncate text-zinc-400">{entry.track.artists.join(" / ")}</span>
                    {entry.play_count > 0 && (
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500">{entry.play_count} 次</span>
                    )}
                  </button>
                ))}
              </div>
            )
          ) : tab === "albums" ? (
            albums.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">暂无收藏专辑</div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {albums.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => onOpenAlbum(al.id)}
                    className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] p-2 text-left hover:bg-white/[0.08]"
                  >
                    {al.cover_url && (
                      <img src={al.cover_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">{al.title}</div>
                      <div className="truncate text-[10px] text-zinc-500">{al.artists.join(" / ")}</div>
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : artists.length === 0 ? (
            <div className="py-4 text-center text-xs text-zinc-500">暂无关注歌手</div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {artists.map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => onOpenArtist(ar.id)}
                  className="flex items-center gap-2.5 rounded-xl bg-white/[0.03] p-2 text-left hover:bg-white/[0.08]"
                >
                  {ar.avatar_url && (
                    <img src={ar.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                  )}
                  <div className="min-w-0 truncate text-xs font-medium text-zinc-100">{ar.name}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
