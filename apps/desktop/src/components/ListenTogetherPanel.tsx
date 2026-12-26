import { useState } from "react";
import type { AuthSessionStatus, PlaybackProgressSnapshot } from "../types";
import type { ListenTogetherSessionHandle } from "../hooks/useListenTogetherSession";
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
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-xs">
      <div className="inline-flex self-start gap-1 rounded-full bg-white/[0.06] p-1 ring-1 ring-white/[0.08]">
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
            className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium transition ${
              modeTab === val
                ? "bg-[var(--ba-accent)] text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {modeTab === "multi" ? (
        <MultiListenTogetherView auth={auth} progress={progress} onNotice={onNotice} />
      ) : (
        <>
      <div
        className={
          "rounded-2xl border border-rose-500/20 bg-gradient-to-br " +
          "from-rose-950/40 via-zinc-900/90 to-sky-950/40 p-4"
        }
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                activeRoomId !== null ? "animate-pulse bg-emerald-400" : "bg-zinc-600"
              }`}
            />
            <span className="font-semibold text-zinc-100">
              {activeRoomId !== null
                ? `正在一起听 · 后台自动同步中（${Math.max(1, users.length)} 人）`
                : "一起听 · 官方互通同步"}
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void refreshStatus()}
            className="rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
          >
            刷新
          </button>
        </div>

        <div className="my-4 flex items-center justify-center gap-5">
          <div className="flex flex-col items-center gap-1">
            {auth?.avatar_url ? (
              <img
                src={auth.avatar_url}
                alt={auth.nickname ?? "我"}
                className="h-12 w-12 rounded-full object-cover ring-2 ring-rose-400/60"
              />
            ) : (
              <div
                className={
                  "flex h-12 w-12 items-center justify-center rounded-full " +
                  "bg-zinc-800 text-zinc-300 ring-2 ring-white/15"
                }
              >
                我
              </div>
            )}
            <span className="max-w-20 truncate text-[11px] text-zinc-300">
              {auth?.nickname ?? "未登录"}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-1">
              <span className="h-1 w-4 rounded-full bg-rose-400/60" />
              <span className="text-[11px] text-rose-300">♥</span>
              <span className="h-1 w-4 rounded-full bg-sky-400/60" />
            </div>
            <span className="text-[10px] text-zinc-400">
              {activeRoomId !== null
                ? `已同步 ${syncCount} 次${
                    lastSyncAt
                      ? ` · ${new Date(lastSyncAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}`
                      : ""
                  }`
                : "等待连接"}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1">
            {partner?.avatar_url ? (
              <img
                src={partner.avatar_url}
                alt={partner.nickname}
                className="h-12 w-12 rounded-full object-cover ring-2 ring-sky-400/60"
              />
            ) : (
              <div
                className={
                  "flex h-12 w-12 items-center justify-center rounded-full border " +
                  "border-dashed border-white/20 bg-zinc-900/80 text-zinc-500"
                }
              >
                +
              </div>
            )}
            <span className="max-w-20 truncate text-[11px] text-zinc-400">
              {partner ? partner.nickname : "等待好友加入"}
            </span>
          </div>
        </div>

        {activeRoomId !== null ? (
          <div className="space-y-2">
            <div
              className={
                "flex items-center justify-between rounded-lg bg-black/30 " +
                "px-2.5 py-1.5 font-mono text-[11px] text-zinc-300"
              }
            >
              <span>房间号: {activeRoomId}</span>
              {syncPlaylist && (
                <span className="text-zinc-400">房间队列 {syncPlaylist.song_ids.length} 首</span>
              )}
            </div>
            {shareUrl !== null && (
              <button
                type="button"
                onClick={() => handleCopyShare(shareUrl)}
                className="w-full rounded-lg bg-sky-600 py-1.5 font-medium text-white hover:bg-sky-500"
              >
                复制官方一起听邀请链接
              </button>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void syncCurrentQueue()}
                className="flex-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                推送当前队列
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void pullRoomQueue()}
                className="flex-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                刷新房间队列
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void endRoom()}
                className={
                  "rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 " +
                  "text-rose-300 hover:bg-rose-500/20"
                }
              >
                结束
              </button>
            </div>
            <div className="text-[11px] text-zinc-400">
              关闭此页面或进入沉浸式播放页后，后台仍会自动保持心跳，切歌、暂停与拖动进度也会自动同步给好友手机端。
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={loading || !auth?.logged_in}
            onClick={() => void createRoom()}
            className={
              "w-full rounded-xl bg-gradient-to-r from-rose-600 to-sky-600 py-2 " +
              "font-medium text-white shadow-lg hover:brightness-110 disabled:opacity-40"
            }
          >
            发起一起听房间
          </button>
        )}
      </div>

      <div className="space-y-2 rounded-xl border border-white/8 bg-zinc-900/60 p-3">
        <div className="font-medium text-zinc-200">通过链接或房间号加入</div>
        <input
          type="text"
          value={inviteInput}
          onChange={(e) => setInviteInput(e.target.value)}
          placeholder="粘贴网易云一起听分享链接或 roomId..."
          className={
            "w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 " +
            "text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
          }
        />
        <input
          type="text"
          value={inviterIdInput}
          onChange={(e) => setInviterIdInput(e.target.value)}
          placeholder="可选：邀请人 ID（链接已含 inviterId 时自动提取）"
          className={
            "w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 " +
            "text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
          }
        />
        <button
          type="button"
          disabled={loading || !auth?.logged_in || inviteInput.trim() === ""}
          onClick={() => void handleJoinSubmit()}
          className={
            "w-full rounded-lg border border-sky-500/30 bg-sky-500/15 py-1.5 " +
            "font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          }
        >
          校验并加入房间
        </button>
      </div>
        </>
      )}
    </div>
  );
}
