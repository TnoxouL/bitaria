import { useCallback, useEffect, useState } from "react";
import { bitariaApi } from "../api";
import type {
  AuthSessionStatus,
  ListenTogetherRoomInfo,
  ListenTogetherStatus,
  PlaybackProgressSnapshot,
  QueueSnapshot,
} from "../types";

interface ListenTogetherPanelProps {
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  onNotice: (msg: string) => void;
}

function parseInviteInput(raw: string): { roomId: string; inviterId: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { roomId: "", inviterId: "" };
  }
  try {
    const parsed = new URL(trimmed);
    const roomId = parsed.searchParams.get("roomId") ?? "";
    const inviterId = parsed.searchParams.get("inviterId") ?? "";
    if (roomId !== "") {
      return { roomId, inviterId };
    }
  } catch {
    void 0;
  }
  const roomMatch = /roomId=([^&\s]+)/i.exec(trimmed);
  const inviterMatch = /inviterId=([^&\s]+)/i.exec(trimmed);
  if (roomMatch !== null) {
    return {
      roomId: decodeURIComponent(roomMatch[1]),
      inviterId: inviterMatch !== null ? decodeURIComponent(inviterMatch[1]) : "",
    };
  }
  return { roomId: trimmed, inviterId: "" };
}

export function ListenTogetherPanel({
  auth,
  progress,
  queue,
  onNotice,
}: ListenTogetherPanelProps) {
  const [status, setStatus] = useState<ListenTogetherStatus | null>(null);
  const [createdRoom, setCreatedRoom] = useState<ListenTogetherRoomInfo | null>(null);
  const [inviteInput, setInviteInput] = useState<string>("");
  const [inviterIdInput, setInviterIdInput] = useState<string>("");
  const [syncCount, setSyncCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);

  const refreshStatus = useCallback(async () => {
    if (!auth?.logged_in) {
      setStatus(null);
      return;
    }
    try {
      const next = await bitariaApi.listenTogetherStatus();
      setStatus(next);
    } catch (err: unknown) {
      onNotice(`获取一起听状态失败: ${String(err)}`);
    }
  }, [auth?.logged_in, onNotice]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const activeRoomId = status?.in_room ? status.room_id : createdRoom?.room_id ?? null;

  useEffect(() => {
    if (activeRoomId === null) {
      return;
    }
    const timer = window.setInterval(() => {
      const songId =
        progress.current_item?.source_type === "provider_track"
          ? progress.current_item.track.id
          : "";
      if (songId === "") {
        return;
      }
      const playStatus = progress.phase.state === "playing" ? "PLAY" : "PAUSE";
      void bitariaApi
        .listenTogetherHeartbeat(activeRoomId, songId, playStatus, progress.position_ms)
        .then(() => setSyncCount((c) => c + 1))
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeRoomId, progress.current_item, progress.phase.state, progress.position_ms]);

  async function handleCreateRoom() {
    if (!auth?.logged_in) {
      onNotice("请先登录网易云账号后再发起一起听");
      return;
    }
    setLoading(true);
    try {
      const room = await bitariaApi.listenTogetherRoomCreate();
      setCreatedRoom(room);
      await refreshStatus();
      onNotice(`已创建一起听房间 ${room.room_id}，复制链接发给好友即可同听`);
    } catch (err: unknown) {
      onNotice(`创建一起听房间失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleJoinRoom() {
    if (!auth?.logged_in) {
      onNotice("请先登录网易云账号后再加入一起听");
      return;
    }
    const parsed = parseInviteInput(inviteInput);
    const roomId = parsed.roomId;
    const inviterId = inviterIdInput.trim() !== "" ? inviterIdInput.trim() : parsed.inviterId;
    if (roomId === "") {
      onNotice("请输入房间号或粘贴网易云一起听邀请链接");
      return;
    }
    setLoading(true);
    try {
      const checked = await bitariaApi.listenTogetherRoomCheck(roomId);
      const resolvedInviter = inviterId !== "" ? inviterId : (checked.creator_id ?? "");
      if (resolvedInviter === "") {
        onNotice("缺少邀请人 ID（inviterId），请粘贴完整分享链接或补充邀请人 ID");
        return;
      }
      await bitariaApi.listenTogetherAccept(roomId, resolvedInviter);
      setCreatedRoom(checked);
      setInviteInput("");
      setInviterIdInput("");
      await refreshStatus();
      onNotice(`已加入一起听房间 ${roomId}`);
    } catch (err: unknown) {
      onNotice(`加入一起听房间失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSyncQueue() {
    if (activeRoomId === null) {
      return;
    }
    const songIds = queue.items
      .filter((item) => item.source_type === "provider_track")
      .map((item) => item.track.id);
    if (songIds.length === 0) {
      onNotice("当前队列暂无网易云在线曲目可同步");
      return;
    }
    setLoading(true);
    try {
      const uid = auth?.user_id !== null && auth?.user_id !== undefined ? String(auth.user_id) : "";
      await bitariaApi.listenTogetherSyncListCommand(
        activeRoomId,
        "REPLACE",
        uid,
        String(Date.now()),
        songIds,
        songIds,
      );
      onNotice(`已同步当前播放队列 (${songIds.length} 首) 到一起听房间`);
    } catch (err: unknown) {
      onNotice(`同步队列失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleEndRoom() {
    if (activeRoomId === null) {
      return;
    }
    setLoading(true);
    try {
      await bitariaApi.listenTogetherEnd(activeRoomId);
      setCreatedRoom(null);
      await refreshStatus();
      onNotice("已退出并结束一起听房间");
    } catch (err: unknown) {
      onNotice(`结束一起听失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  function handleCopyShare(url: string) {
    void navigator.clipboard
      .writeText(url)
      .then(() => onNotice("已复制网易云一起听邀请链接，可直接发给好友手机端打开"))
      .catch(() => onNotice("复制失败，请手动选中链接复制"));
  }

  const users = status?.users ?? [];
  const shareUrl =
    createdRoom?.share_url ??
    (activeRoomId !== null
      ? `https://st.music.163.com/listen-together/share/?roomId=${encodeURIComponent(activeRoomId)}`
      : null);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-xs">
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
              {activeRoomId !== null ? "正在一起听" : "一起听 · 双人/多人同步"}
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

        <div className="my-4 flex items-center justify-center gap-4">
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
              {activeRoomId !== null ? `已同步 ${syncCount} 次` : "等待连接"}
            </span>
          </div>

          <div className="flex flex-col items-center gap-1">
            {users.length > 1 && users[1].avatar_url ? (
              <img
                src={users[1].avatar_url}
                alt={users[1].nickname}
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
              {users.length > 1 ? users[1].nickname : "等待好友加入"}
            </span>
          </div>
        </div>

        {activeRoomId !== null ? (
          <div className="space-y-2">
            <div className="rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300">
              房间号: {activeRoomId}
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
                onClick={() => void handleSyncQueue()}
                className="flex-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                同步当前队列
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleEndRoom()}
                className={
                  "rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 " +
                  "text-rose-300 hover:bg-rose-500/20"
                }
              >
                结束
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={loading || !auth?.logged_in}
            onClick={() => void handleCreateRoom()}
            className={
              "w-full rounded-xl bg-gradient-to-r from-rose-600 to-sky-600 py-2 " +
              "font-medium text-white shadow-lg hover:brightness-110 disabled:opacity-40"
            }
          >
            发起一起听房间
          </button>
        )}
      </div>

      <div className="rounded-xl border border-white/8 bg-zinc-900/60 p-3 space-y-2">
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
          onClick={() => void handleJoinRoom()}
          className={
            "w-full rounded-lg border border-sky-500/30 bg-sky-500/15 py-1.5 " +
            "font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          }
        >
          校验并加入房间
        </button>
      </div>

      <div
        className={
          "rounded-xl border border-dashed border-white/10 bg-zinc-900/30 " +
          "p-3 text-[11px] leading-relaxed text-zinc-400"
        }
      >
        <div className="font-medium text-zinc-300">同听人数与陌生人列表（接口预留）</div>
        <div className="mt-1">
          当前已接入网易云官方一起听房间创建、校验、加入、进度心跳与队列同步。手机端「实时多少人在听」及「同听陌生人允许一起听列表」属于移动端私有在线池协议，待补充抓包端点后即可直接接入展示。
        </div>
      </div>
    </div>
  );
}
