import { useCallback, useEffect, useState } from "react";
import { bitariaApi } from "../api";
import { parseListenTogetherInvite } from "../hooks/useListenTogetherSession";
import type { AuthSessionStatus, ListenTogetherUser, PlaybackProgressSnapshot } from "../types";

interface MultiLtSnapshot {
  in_room: boolean;
  room_id: string | null;
  creator_id: string | null;
  chat_room_id: string | null;
  online_count: number;
  users: ListenTogetherUser[];
  song_id: string | null;
  song_biz_id: string | null;
  played_ms: number;
  duration_ms: number;
  wait_song_count: number;
  share_url: string | null;
}

interface MultiLtChatRecord {
  id: string;
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  text: string;
  time_ms: number;
}

interface MultiLtChatPage {
  records: MultiLtChatRecord[];
  more: boolean;
  cursor: string | null;
}

interface MultiListenTogetherViewProps {
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  onNotice: (msg: string) => void;
}

function invokeMulti<T>(action: string, params?: Record<string, unknown>): Promise<T> {
  return bitariaApi.providerInvokeExtension("netease", action, params ?? {}) as Promise<T>;
}

export function MultiListenTogetherView({
  auth,
  progress,
  onNotice,
}: MultiListenTogetherViewProps) {
  const [snap, setSnap] = useState<MultiLtSnapshot | null>(null);
  const [allowStranger, setAllowStranger] = useState(true);
  const [joinInput, setJoinInput] = useState("");
  const [chatRecords, setChatRecords] = useState<MultiLtChatRecord[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [loading, setLoading] = useState(false);

  const currentSongId =
    progress.current_item?.source_type === "provider_track"
      ? progress.current_item.track.id
      : "";

  const refreshStatus = useCallback(async () => {
    if (!auth?.logged_in) {
      setSnap(null);
      return;
    }
    try {
      const next = await invokeMulti<MultiLtSnapshot>("listen_together.multi_status");
      setSnap(next);
    } catch {
      void 0;
    }
  }, [auth?.logged_in]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const activeRoomId = snap?.in_room ? snap.room_id : null;

  useEffect(() => {
    if (!activeRoomId || !auth?.logged_in) {
      setChatRecords([]);
      return;
    }
    const poll = () => {
      void invokeMulti<MultiLtSnapshot>("listen_together.multi_status")
        .then(setSnap)
        .catch(() => {});
      void invokeMulti<MultiLtChatPage>("listen_together.multi_chat_history", {
        room_id: activeRoomId,
      })
        .then((page) => setChatRecords(page.records ?? []))
        .catch(() => {});
    };
    poll();
    const statusTimer = window.setInterval(poll, 5000);
    const hbTimer = window.setInterval(() => {
      void invokeMulti("listen_together.multi_heartbeat", { room_id: activeRoomId }).catch(
        () => {},
      );
    }, 12000);
    return () => {
      window.clearInterval(statusTimer);
      window.clearInterval(hbTimer);
    };
  }, [activeRoomId, auth?.logged_in]);

  async function handleCreate() {
    if (!auth?.logged_in) {
      onNotice("请先登录网易云账号");
      return;
    }
    if (!currentSongId) {
      onNotice("请先播放一首网易云在线歌曲作为房间初始曲目");
      return;
    }
    setLoading(true);
    try {
      const next = await invokeMulti<MultiLtSnapshot>("listen_together.multi_create", {
        song_id: currentSongId,
        allow_stranger: allowStranger,
      });
      setSnap(next);
      onNotice(`已创建多人一起听房间${next.room_id ? ` ${next.room_id}` : ""}`);
    } catch (err) {
      onNotice(`创建多人房间失败：${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleJoin() {
    if (!auth?.logged_in) {
      onNotice("请先登录网易云账号");
      return;
    }
    const parsed = parseListenTogetherInvite(joinInput);
    if (!parsed.roomId) {
      onNotice("请粘贴网易云多人一起听分享链接或房间号");
      return;
    }
    setLoading(true);
    try {
      const next = await invokeMulti<MultiLtSnapshot>("listen_together.multi_join", {
        room_id: parsed.roomId,
        inviter_uid: parsed.inviterId,
      });
      setSnap(next);
      setJoinInput("");
      onNotice(`已加入多人一起听房间 ${parsed.roomId}`);
    } catch (err) {
      onNotice(`加入多人房间失败：${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleOperate(operate: number, label: string) {
    if (!activeRoomId) return;
    const songId = operate === 1 ? currentSongId : (snap?.song_id ?? currentSongId);
    if (!songId) {
      onNotice("当前没有可操作的网易云歌曲");
      return;
    }
    setLoading(true);
    try {
      await invokeMulti("listen_together.multi_operate", {
        room_id: activeRoomId,
        song_id: songId,
        biz_id: operate === 1 ? "0" : (snap?.song_biz_id ?? "0"),
        operate,
      });
      onNotice(label);
      await refreshStatus();
    } catch (err) {
      onNotice(`${label}失败：${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleExit() {
    if (!activeRoomId) return;
    setLoading(true);
    try {
      await invokeMulti("listen_together.multi_exit", { room_id: activeRoomId });
      setSnap(null);
      setChatRecords([]);
      onNotice("已离开多人一起听房间");
    } catch (err) {
      onNotice(`离开房间失败：${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendChat() {
    const text = chatInput.trim();
    if (!activeRoomId || !text) return;
    setChatInput("");
    try {
      await invokeMulti("listen_together.multi_chat_send", {
        room_id: activeRoomId,
        text,
      });
      const page = await invokeMulti<MultiLtChatPage>("listen_together.multi_chat_history", {
        room_id: activeRoomId,
      });
      setChatRecords(page.records ?? []);
    } catch (err) {
      onNotice(`发送消息失败：${String(err)}`);
    }
  }

  return (
    <div className="space-y-3 text-xs">
      <div
        className={
          "rounded-2xl border border-sky-500/20 bg-gradient-to-br " +
          "from-sky-950/40 via-zinc-900/90 to-indigo-950/40 p-4"
        }
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                activeRoomId ? "animate-pulse bg-emerald-400" : "bg-zinc-600"
              }`}
            />
            <span className="font-semibold text-zinc-100">
              {activeRoomId
                ? `多人一起听 · 实时 ${Math.max(1, snap?.online_count ?? 1)} 人在线`
                : "多人一起听 · 手机端互通房间"}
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

        {activeRoomId && snap ? (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {snap.users.map((u) => (
                <div
                  key={u.user_id}
                  className="flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2 py-1"
                >
                  {u.avatar_url ? (
                    <img
                      src={u.avatar_url}
                      alt={u.nickname}
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-700 text-[10px]">
                      {u.nickname.slice(0, 1) || "听"}
                    </span>
                  )}
                  <span className="max-w-20 truncate text-[11px] text-zinc-200">{u.nickname}</span>
                </div>
              ))}
            </div>

            <div
              className={
                "flex items-center justify-between rounded-lg bg-black/30 " +
                "px-2.5 py-1.5 font-mono text-[11px] text-zinc-300"
              }
            >
              <span>房间号: {activeRoomId}</span>
              <span className="text-zinc-400">待播 {snap.wait_song_count} 首</span>
            </div>

            {snap.share_url && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(snap.share_url!)
                    .then(() => onNotice("已复制多人一起听分享链接，好友手机端可直接打开加入"))
                    .catch(() => onNotice("复制失败"));
                }}
                className="w-full rounded-lg bg-sky-600 py-1.5 font-medium text-white hover:bg-sky-500"
              >
                复制官方多人分享链接
              </button>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(1, "已推荐当前歌曲到房间待播")}
                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                推当前歌
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(3, "已为当前曲目点赞")}
                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                点赞
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(4, "已请求切下一首")}
                className="rounded-lg border border-white/10 bg-white/5 py-1.5 text-zinc-200 hover:bg-white/10"
              >
                切下一首
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleExit()}
                className={
                  "rounded-lg border border-rose-500/30 bg-rose-500/10 py-1.5 " +
                  "text-rose-300 hover:bg-rose-500/20"
                }
              >
                离开
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={allowStranger}
                onChange={(e) => setAllowStranger(e.target.checked)}
                className="accent-sky-500"
              />
              <span>允许同曲陌生人匹配加入（开放房间）</span>
            </label>
            <button
              type="button"
              disabled={loading || !auth?.logged_in}
              onClick={() => void handleCreate()}
              className={
                "w-full rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 py-2 " +
                "font-medium text-white shadow-lg hover:brightness-110 disabled:opacity-40"
              }
            >
              以当前播放曲目发起多人一起听
            </button>
          </div>
        )}
      </div>

      {activeRoomId && (
        <div className="space-y-2 rounded-xl border border-white/8 bg-zinc-900/60 p-3">
          <div className="font-medium text-zinc-200">房间聊天</div>
          <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
            {chatRecords.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-zinc-500">暂无聊天消息</div>
            ) : (
              chatRecords.map((m, idx) => (
                <div key={m.id || `${m.user_id}-${idx}`} className="text-[11px] text-zinc-300">
                  <span className="font-medium text-sky-300">{m.nickname || m.user_id}：</span>
                  <span>{m.text}</span>
                </div>
              ))
            )}
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSendChat();
              }}
              placeholder="说点什么..."
              className={
                "min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 " +
                "text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
              }
            />
            <button
              type="button"
              onClick={() => void handleSendChat()}
              className="rounded-lg bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-500"
            >
              发送
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-white/8 bg-zinc-900/60 p-3">
        <div className="font-medium text-zinc-200">加入手机端多人一起听房间</div>
        <input
          type="text"
          value={joinInput}
          onChange={(e) => setJoinInput(e.target.value)}
          placeholder="粘贴 multishare 分享链接或房间号..."
          className={
            "w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 " +
            "text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
          }
        />
        <button
          type="button"
          disabled={loading || !auth?.logged_in || joinInput.trim() === ""}
          onClick={() => void handleJoin()}
          className={
            "w-full rounded-lg border border-sky-500/30 bg-sky-500/15 py-1.5 " +
            "font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
          }
        >
          加入多人房间
        </button>
      </div>
    </div>
  );
}
