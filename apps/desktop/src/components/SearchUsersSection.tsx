import { useEffect, useState } from "react";
import { Loader2, Music, Play, UserCheck, UserPlus, Users } from "lucide-react";
import { bitariaApi } from "../api";
import type { PlaylistSummary, TrackSummary } from "../types";

export interface SearchUserItem {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  signature: string;
  gender: number;
  followed: boolean;
  playlist_count: number;
  followeds: number;
}

interface PlayRecordEntry {
  play_count: number;
  score: number;
  track: TrackSummary;
}

interface SearchUsersSectionProps {
  keywords: string;
  selectedUser: SearchUserItem | null;
  currentUserId?: string | null;
  onSelectUser: (user: SearchUserItem | null) => void;
  onOpenPlaylist: (playlistId: string) => void;
  onPlayTracks: (tracks: TrackSummary[], startIndex: number) => void;
  onNotice: (msg: string) => void;
}

export function SearchUsersSection({
  keywords,
  selectedUser,
  currentUserId,
  onSelectUser,
  onOpenPlaylist,
  onPlayTracks,
  onNotice,
}: SearchUsersSectionProps) {
  const [users, setUsers] = useState<SearchUserItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([]);
  const [playRecords, setPlayRecords] = useState<PlayRecordEntry[]>([]);
  const [recordType, setRecordType] = useState<0 | 1>(1);
  const [detailLoading, setDetailLoading] = useState(false);
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const q = keywords.trim();
    if (!q) {
      setUsers([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (
      bitariaApi.providerInvokeExtension("netease", "catalog.search_users", {
        keyword: q,
        limit: 30,
        offset: 0,
      }) as Promise<{ users?: SearchUserItem[] }>
    )
      .then((res) => {
        if (!cancelled) {
          setUsers(Array.isArray(res?.users) ? res.users : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setUsers([]);
          onNotice(`搜索用户失败：${String(err)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [keywords, onNotice]);

  useEffect(() => {
    if (selectedUser === null) {
      setUserPlaylists([]);
      setPlayRecords([]);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    void Promise.allSettled([
      bitariaApi.userPlaylists(selectedUser.user_id, 50, 0),
      bitariaApi.providerInvokeExtension("netease", "catalog.play_record", {
        uid: selectedUser.user_id,
        type: recordType,
      }) as Promise<{ records?: PlayRecordEntry[] }>,
    ])
      .then(([playlistsRes, recordRes]) => {
        if (cancelled) return;
        setUserPlaylists(playlistsRes.status === "fulfilled" ? playlistsRes.value : []);
        setPlayRecords(
          recordRes.status === "fulfilled" && Array.isArray(recordRes.value?.records)
            ? recordRes.value.records.slice(0, 20)
            : [],
        );
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedUser?.user_id, recordType]);

  async function toggleFollow(user: SearchUserItem) {
    if (followingMap[user.user_id]) return;
    const nextFollow = !user.followed;
    setFollowingMap((prev) => ({ ...prev, [user.user_id]: true }));
    try {
      await bitariaApi.providerInvokeExtension("netease", "user.follow", {
        user_id: user.user_id,
        follow: nextFollow,
      });
      setUsers((prev) =>
        prev.map((u) => (u.user_id === user.user_id ? { ...u, followed: nextFollow } : u)),
      );
      if (selectedUser?.user_id === user.user_id) {
        onSelectUser({ ...user, followed: nextFollow });
      }
      onNotice(nextFollow ? `已关注 ${user.nickname}` : `已取消关注 ${user.nickname}`);
    } catch (err) {
      onNotice(`关注操作失败：${String(err)}`);
    } finally {
      setFollowingMap((prev) => ({ ...prev, [user.user_id]: false }));
    }
  }

  if (selectedUser !== null) {
    const isSelf = currentUserId != null && selectedUser.user_id === currentUserId;
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.03] p-5">
          <div className="flex min-w-0 items-center gap-4">
            {selectedUser.avatar_url ? (
              <img
                src={selectedUser.avatar_url}
                alt=""
                className="h-16 w-16 shrink-0 rounded-full border border-white/10 object-cover"
              />
            ) : (
              <div
                className={
                  "flex h-16 w-16 shrink-0 items-center justify-center " +
                  "rounded-full bg-white/10 text-zinc-300"
                }
              >
                <Users className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="truncate text-lg font-semibold text-white">{selectedUser.nickname}</div>
                {isSelf && (
                  <span className="shrink-0 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] text-zinc-300">
                    我的主页
                  </span>
                )}
              </div>
              <div className="mt-1 line-clamp-2 text-xs text-zinc-400">
                {selectedUser.signature || "这个人很懒，什么都没写"}
              </div>
              <div className="mt-1.5 text-[11px] text-zinc-500">
                歌单 {selectedUser.playlist_count} · 粉丝 {selectedUser.followeds}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!isSelf && (
              <button
                type="button"
                disabled={Boolean(followingMap[selectedUser.user_id])}
                onClick={() => void toggleFollow(selectedUser)}
                className={
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs " +
                  (selectedUser.followed
                    ? "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]"
                    : "ba-accent-solid font-medium")
                }
              >
                {selectedUser.followed ? (
                  <UserCheck className="h-3.5 w-3.5" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                <span>{selectedUser.followed ? "已关注" : "关注"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectUser(null)}
              className={
                "cursor-pointer rounded-full bg-white/[0.06] px-3 py-1.5 " +
                "text-xs text-zinc-300 hover:bg-white/[0.12]"
              }
            >
              返回列表
            </button>
          </div>
        </div>

        {detailLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载用户歌单与听歌排行...</span>
          </div>
        ) : (
          <>
            <div>
              <h2 className="mb-3 text-sm font-semibold text-zinc-100">公开歌单 ({userPlaylists.length})</h2>
              {userPlaylists.length === 0 ? (
                <div className="rounded-xl bg-white/[0.02] p-4 text-xs text-zinc-500">暂无公开歌单</div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {userPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => onOpenPlaylist(pl.id)}
                      className={
                        "group flex flex-col rounded-xl bg-white/[0.03] p-2.5 " +
                        "text-left transition hover:bg-white/[0.07]"
                      }
                    >
                      <div className="aspect-square w-full overflow-hidden rounded-lg bg-white/[0.05]">
                        {pl.cover_url ? (
                          <img src={pl.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-500">
                            <Music className="h-6 w-6" />
                          </div>
                        )}
                      </div>
                      <div className="mt-2 truncate text-xs font-medium text-zinc-100">{pl.title}</div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">{pl.track_count} 首</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">听歌排行</h2>
                <div className="flex gap-1 rounded-full bg-white/[0.05] p-0.5 text-[11px]">
                  {([1, 0] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setRecordType(t);
                      }}
                      className={`cursor-pointer rounded-full px-2.5 py-1 transition ${
                        recordType === t ? "ba-accent-solid font-medium" : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {t === 1 ? "最近一周" : "所有时间"}
                    </button>
                  ))}
                </div>
              </div>
              {playRecords.length === 0 ? (
                <div className="rounded-xl bg-white/[0.02] p-4 text-xs text-zinc-500">
                  该用户未公开听歌排行或暂无记录
                </div>
              ) : (
                <div className="divide-y divide-white/[0.05] rounded-xl bg-white/[0.02]">
                  {playRecords.map((entry, idx) => (
                    <button
                      key={`${entry.track.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        onPlayTracks(
                          playRecords.map((r) => r.track),
                          idx,
                        )
                      }
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-white/[0.05]"
                    >
                      <span className="w-5 text-right font-mono text-zinc-500">{idx + 1}</span>
                      <Play className="h-3 w-3 shrink-0 text-zinc-500" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-zinc-100">{entry.track.title}</div>
                        <div className="truncate text-[11px] text-zinc-500">
                          {entry.track.artists.join(" / ")}
                        </div>
                      </div>
                      {entry.play_count > 0 && (
                        <span className="shrink-0 font-mono text-[11px] text-zinc-400">{entry.play_count} 次</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>正在搜索用户...</span>
      </div>
    );
  }

  if (users.length === 0) {
    return (
      <div className="py-16 text-center text-xs text-zinc-500">
        {keywords.trim() === "" ? "输入昵称或关键词搜索网易云用户" : "未找到匹配的用户"}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {users.map((user) => (
        <div
          key={user.user_id}
          onClick={() => onSelectUser(user)}
          className={
            "flex cursor-pointer items-center justify-between gap-3 rounded-2xl " +
            "bg-white/[0.03] p-3.5 transition hover:bg-white/[0.07]"
          }
        >
          <div className="flex min-w-0 items-center gap-3">
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt=""
                loading="lazy"
                className="h-12 w-12 shrink-0 rounded-full border border-white/10 object-cover"
              />
            ) : (
              <div
                className={
                  "flex h-12 w-12 shrink-0 items-center justify-center " +
                  "rounded-full bg-white/10 text-zinc-300"
                }
              >
                <Users className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-white">{user.nickname}</div>
              <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                {user.signature || `歌单 ${user.playlist_count} · 粉丝 ${user.followeds}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(followingMap[user.user_id])}
            onClick={(e) => {
              e.stopPropagation();
              void toggleFollow(user);
            }}
            className={
              "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-[11px] " +
              (user.followed
                ? "bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]"
                : "ba-accent-solid font-medium")
            }
          >
            {user.followed ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
            <span>{user.followed ? "已关注" : "关注"}</span>
          </button>
        </div>
      ))}
    </div>
  );
}
