import { useState } from "react";
import {
  Copy,
  Disc3,
  Headphones,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Upload,
  Download,
} from "lucide-react";
import type { AuthSessionStatus, PlaybackProgressSnapshot } from "../types";
import type { ListenTogetherSessionHandle } from "../hooks/useListenTogetherSession";
import { useTrackOnlineCount } from "../hooks/useTrackChorus";
import { usePluginManager } from "../plugins/registry";
import { MultiListenTogetherView } from "./MultiListenTogetherView";

interface ListenTogetherPanelProps {
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  session: ListenTogetherSessionHandle;
  onNotice: (msg: string) => void;
}

export function ListenTogetherPanel({
  auth,
  progress,
  session,
  onNotice,
}: ListenTogetherPanelProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const onlineCountText = useTrackOnlineCount();
  const [modeTab, setModeTab] = useState<"double" | "multi">("double");
  const [inviteInput, setInviteInput] = useState<string>("");
  const [inviterIdInput, setInviterIdInput] = useState<string>("");

  const {
    activeRoomId,
    users,
    shareUrl,
    syncCount,
    lastSyncAt,
    syncPlaylist,
    loading,
    refreshStatus,
    createRoom,
    joinRoom,
    syncCurrentQueue,
    pullRoomQueue,
    endRoom,
  } = session;

  const currentTrack =
    progress.current_item?.source_type === "provider_track" ? progress.current_item.track : null;

  const cardCls = isLight
    ? "rounded-2xl border border-black/[0.06] bg-black/[0.025]"
    : "rounded-2xl border border-white/[0.07] bg-white/[0.03]";
  const subtlePillCls = isLight
    ? "bg-black/[0.04] text-zinc-700 hover:bg-black/[0.08]"
    : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]";
  const inputCls = isLight
    ? "rounded-xl border border-black/[0.08] bg-white/90 px-3 py-2 text-xs text-zinc-900 " +
      "placeholder:text-zinc-400 outline-none transition focus:border-black/20"
    : "rounded-xl border border-white/[0.08] bg-white/[0.05] px-3 py-2 text-xs text-zinc-100 " +
      "placeholder:text-zinc-500 outline-none transition focus:border-white/20";
  const primaryText = isLight ? "text-zinc-900" : "text-zinc-100";
  const mutedText = isLight ? "text-zinc-500" : "text-zinc-400";

  function handleCopyShare(url: string) {
    void navigator.clipboard
      .writeText(url)
      .then(() => onNotice("已复制网易云一起听邀请链接，可直接发给好友手机端打开"))
      .catch(() => onNotice("复制失败，请手动选中链接复制"));
  }

  async function handleJoinSubmit() {
    const ok = await joinRoom(inviteInput, inviterIdInput);
    if (ok) {
      setInviteInput("");
      setInviterIdInput("");
    }
  }

  const partner = users.find((u) => String(auth?.user_id ?? "") !== u.user_id) ?? users[1] ?? null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2 py-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className={`text-base font-semibold tracking-tight ${primaryText}`}>一起听</h1>
          {onlineCountText && (
            <span className={`inline-flex items-center gap-1.5 text-[11px] tabular-nums ${mutedText}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span>当前曲目 {onlineCountText}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div
            className={
              "inline-flex gap-1 rounded-full p-1 " +
              (isLight
                ? "bg-black/[0.04] ring-1 ring-black/[0.06]"
                : "bg-white/[0.06] ring-1 ring-white/[0.08]")
            }
          >
            {(
              [
                ["double", "双人一起听"],
                ["multi", "多人一起听"],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setModeTab(val)}
                className={`cursor-pointer rounded-full px-3.5 py-1 text-[11px] font-medium transition ${
                  modeTab === val
                    ? "ba-accent-solid shadow-sm"
                    : `${mutedText} hover:${primaryText}`
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {modeTab === "double" && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void refreshStatus()}
              title="刷新房间状态"
              className={
                `flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ` +
                `transition disabled:opacity-40 ${subtlePillCls}`
              }
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>
      </div>

      {modeTab === "multi" ? (
        <MultiListenTogetherView auth={auth} progress={progress} onNotice={onNotice} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)]">
          <div className={`${cardCls} flex flex-col justify-between p-6`}>
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      activeRoomId !== null ? "bg-emerald-500" : isLight ? "bg-zinc-300" : "bg-zinc-600"
                    }`}
                  />
                  <span className={`text-[13px] font-semibold ${primaryText}`}>
                    {activeRoomId !== null
                      ? `正在一起听 · ${Math.max(1, users.length)} 人同步中`
                      : "双人一起听 · 官方互通"}
                  </span>
                </div>
                {activeRoomId !== null && (
                  <span className={`font-mono text-[11px] ${mutedText}`}>#{activeRoomId}</span>
                )}
              </div>

              {currentTrack && (
                <div
                  className={
                    "mt-4 flex items-center gap-3 rounded-xl px-3 py-2 " +
                    (isLight ? "bg-black/[0.03]" : "bg-white/[0.04]")
                  }
                >
                  {currentTrack.cover_url ? (
                    <img
                      src={currentTrack.cover_url}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div
                      className={
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg " +
                        (isLight ? "bg-black/[0.06]" : "bg-white/[0.08]")
                      }
                    >
                      <Disc3 className={`h-4 w-4 ${mutedText}`} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-xs font-medium ${primaryText}`}>
                      {currentTrack.title}
                    </div>
                    <div className={`truncate text-[11px] ${mutedText}`}>
                      {currentTrack.artists.join(" / ")}
                    </div>
                  </div>
                </div>
              )}

              <div className="my-7 flex items-center justify-center gap-6">
                <div className="flex flex-col items-center gap-2">
                  {auth?.avatar_url ? (
                    <img
                      src={auth.avatar_url}
                      alt={auth.nickname ?? "我"}
                      className={
                        "h-16 w-16 rounded-full object-cover ring-2 " +
                        (isLight ? "ring-black/[0.08]" : "ring-white/15")
                      }
                    />
                  ) : (
                    <div
                      className={
                        "flex h-16 w-16 items-center justify-center rounded-full text-sm font-medium " +
                        (isLight ? "bg-black/[0.06] text-zinc-600" : "bg-white/[0.08] text-zinc-300")
                      }
                    >
                      我
                    </div>
                  )}
                  <span className={`max-w-24 truncate text-xs font-medium ${primaryText}`}>
                    {auth?.nickname ?? "未登录"}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-[1.5px] w-6 rounded-full ${
                        activeRoomId !== null
                          ? "bg-emerald-500/60"
                          : isLight
                            ? "bg-black/10"
                            : "bg-white/15"
                      }`}
                    />
                    <div
                      className={
                        "flex h-8 w-8 items-center justify-center rounded-full " +
                        (activeRoomId !== null
                          ? "bg-emerald-500/12 text-emerald-500"
                          : isLight
                            ? "bg-black/[0.04] text-zinc-400"
                            : "bg-white/[0.06] text-zinc-400")
                      }
                    >
                      <Headphones className="h-4 w-4" />
                    </div>
                    <span
                      className={`h-[1.5px] w-6 rounded-full ${
                        activeRoomId !== null
                          ? "bg-emerald-500/60"
                          : isLight
                            ? "bg-black/10"
                            : "bg-white/15"
                      }`}
                    />
                  </div>
                  <span className={`text-[10.5px] tabular-nums ${mutedText}`}>
                    {activeRoomId !== null
                      ? `已同步 ${syncCount} 次${
                          lastSyncAt
                            ? ` · ${new Date(lastSyncAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}`
                            : ""
                        }`
                      : "等待连接"}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-2">
                  {partner?.avatar_url ? (
                    <img
                      src={partner.avatar_url}
                      alt={partner.nickname}
                      className={
                        "h-16 w-16 rounded-full object-cover ring-2 " +
                        (isLight ? "ring-black/[0.08]" : "ring-white/15")
                      }
                    />
                  ) : (
                    <div
                      className={
                        "flex h-16 w-16 items-center justify-center rounded-full border border-dashed " +
                        (isLight
                          ? "border-black/15 bg-black/[0.02] text-zinc-400"
                          : "border-white/20 bg-white/[0.03] text-zinc-500")
                      }
                    >
                      <Plus className="h-5 w-5" />
                    </div>
                  )}
                  <span className={`max-w-24 truncate text-xs ${mutedText}`}>
                    {partner ? partner.nickname : "等待好友加入"}
                  </span>
                </div>
              </div>
            </div>

            {activeRoomId !== null ? (
              <div className="space-y-2.5">
                {shareUrl !== null && (
                  <button
                    type="button"
                    onClick={() => handleCopyShare(shareUrl)}
                    className={
                      "ba-btn ba-accent-solid flex w-full cursor-pointer items-center " +
                      "justify-center gap-1.5 rounded-full py-2.5 text-xs font-medium"
                    }
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制官方一起听邀请链接</span>
                  </button>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void syncCurrentQueue()}
                    className={
                      `flex cursor-pointer items-center justify-center gap-1 rounded-xl ` +
                      `py-2 text-[11px] font-medium transition disabled:opacity-40 ${subtlePillCls}`
                    }
                  >
                    <Upload className="h-3 w-3" />
                    <span>推送队列</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void pullRoomQueue()}
                    className={
                      `flex cursor-pointer items-center justify-center gap-1 rounded-xl ` +
                      `py-2 text-[11px] font-medium transition disabled:opacity-40 ${subtlePillCls}`
                    }
                  >
                    <Download className="h-3 w-3" />
                    <span>
                      拉取队列{syncPlaylist ? ` (${syncPlaylist.song_ids.length})` : ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void endRoom()}
                    className={
                      "flex cursor-pointer items-center justify-center gap-1 rounded-xl " +
                      "bg-rose-500/10 py-2 text-[11px] font-medium text-rose-500 " +
                      "transition hover:bg-rose-500/20 disabled:opacity-40"
                    }
                  >
                    <LogOut className="h-3 w-3" />
                    <span>结束房间</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={loading || !auth?.logged_in}
                onClick={() => void createRoom()}
                className={
                  "ba-btn ba-accent-solid w-full cursor-pointer rounded-full py-2.5 " +
                  "text-xs font-medium disabled:opacity-40"
                }
              >
                {auth?.logged_in ? "发起一起听房间" : "请先登录网易云账号"}
              </button>
            )}
          </div>

          <div className={`${cardCls} flex flex-col justify-between gap-4 p-6`}>
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Link2 className={`h-4 w-4 ${mutedText}`} />
                <span className={`text-[13px] font-semibold ${primaryText}`}>通过邀请链接加入</span>
              </div>
              <p className={`text-[11px] leading-relaxed ${mutedText}`}>
                粘贴好友从网易云手机端分享的一起听链接或房间号，即可实时同步播放进度、切歌与队列。
              </p>
              <div className="space-y-2.5 pt-1">
                <input
                  type="text"
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="粘贴网易云一起听分享链接或 roomId..."
                  className={`w-full ${inputCls}`}
                />
                <input
                  type="text"
                  value={inviterIdInput}
                  onChange={(e) => setInviterIdInput(e.target.value)}
                  placeholder="可选：邀请人 ID（链接已含时自动提取）"
                  className={`w-full ${inputCls}`}
                />
              </div>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                disabled={loading || !auth?.logged_in || inviteInput.trim() === ""}
                onClick={() => void handleJoinSubmit()}
                className={
                  `w-full cursor-pointer rounded-full py-2.5 text-xs font-medium ` +
                  `transition disabled:opacity-40 ${subtlePillCls}`
                }
              >
                校验并加入房间
              </button>
              <div className={`text-[11px] leading-relaxed ${mutedText}`}>
                建立连接后离开本页或进入沉浸播放页，后台仍会保持心跳，切歌、暂停与拖动进度自动同步。
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
