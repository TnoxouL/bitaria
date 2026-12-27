import { useCallback, useEffect, useState } from "react";
import {
  Copy,
  Link2,
  LogOut,
  MessageCircle,
  PlusCircle,
  RefreshCw,
  Send,
  SkipForward,
  ThumbsUp,
  Users,
} from "lucide-react";
import { bitariaApi } from "../api";
import { parseListenTogetherInvite } from "../hooks/useListenTogetherSession";
import { usePluginManager } from "../plugins/registry";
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
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [snap, setSnap] = useState<MultiLtSnapshot | null>(null);
  const [allowStranger, setAllowStranger] = useState(true);
  const [joinInput, setJoinInput] = useState("");
  const [chatRecords, setChatRecords] = useState<MultiLtChatRecord[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [loading, setLoading] = useState(false);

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
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)]">
      <div className={`${cardCls} flex flex-col justify-between p-6`}>
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  activeRoomId ? "bg-emerald-500" : isLight ? "bg-zinc-300" : "bg-zinc-600"
                }`}
              />
              <span className={`text-[13px] font-semibold ${primaryText}`}>
                {activeRoomId
                  ? `多人一起听 · ${Math.max(1, snap?.online_count ?? 1)} 人在线`
                  : "多人一起听 · 手机端互通房间"}
              </span>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void refreshStatus()}
              title="刷新多人房间状态"
              className={
                `flex h-7 w-7 cursor-pointer items-center justify-center rounded-full ` +
                `transition disabled:opacity-40 ${subtlePillCls}`
              }
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {activeRoomId && snap ? (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {snap.users.map((u) => (
                  <div
                    key={u.user_id}
                    className={
                      "flex items-center gap-2 rounded-full px-2.5 py-1 " +
                      (isLight ? "bg-black/[0.04]" : "bg-white/[0.06]")
                    }
                  >
                    {u.avatar_url ? (
                      <img
                        src={u.avatar_url}
                        alt={u.nickname}
                        className="h-6 w-6 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className={
                          "flex h-6 w-6 items-center justify-center rounded-full text-[10px] " +
                          (isLight ? "bg-black/10 text-zinc-700" : "bg-white/10 text-zinc-200")
                        }
                      >
                        {u.nickname.slice(0, 1) || "听"}
                      </span>
                    )}
                    <span className={`max-w-24 truncate text-[11px] font-medium ${primaryText}`}>
                      {u.nickname}
                    </span>
                  </div>
                ))}
              </div>

              <div
                className={
                  "flex items-center justify-between rounded-xl px-3 py-2 font-mono text-[11px] " +
                  (isLight ? "bg-black/[0.03] text-zinc-600" : "bg-white/[0.04] text-zinc-300")
                }
              >
                <span>房间号 #{activeRoomId}</span>
                <span className={mutedText}>待播 {snap.wait_song_count} 首</span>
              </div>
            </div>
          ) : (
            <div className="my-7 flex flex-col items-center gap-3 text-center">
              <div
                className={
                  "flex h-14 w-14 items-center justify-center rounded-2xl " +
                  (isLight ? "bg-black/[0.04] text-zinc-500" : "bg-white/[0.06] text-zinc-400")
                }
              >
                <Users className="h-6 w-6" />
              </div>
              <div className={`text-xs ${mutedText}`}>
                创建多人房间，支持与好友或同曲听友同步听歌、点歌、点赞和实时聊天
              </div>
              <label className={`flex cursor-pointer items-center gap-2 text-[11px] ${mutedText}`}>
                <input
                  type="checkbox"
                  checked={allowStranger}
                  onChange={(e) => setAllowStranger(e.target.checked)}
                  className="accent-[var(--ba-accent)]"
                />
                <span>允许同曲陌生人匹配加入（开放房间）</span>
              </label>
            </div>
          )}
        </div>

        {activeRoomId && snap ? (
          <div className="mt-5 space-y-2.5">
            {snap.share_url && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(snap.share_url!)
                    .then(() => onNotice("已复制多人一起听分享链接，好友手机端可直接打开加入"))
                    .catch(() => onNotice("复制失败"));
                }}
                className={
                  "ba-btn ba-accent-solid flex w-full cursor-pointer items-center " +
                  "justify-center gap-1.5 rounded-full py-2.5 text-xs font-medium"
                }
              >
                <Copy className="h-3.5 w-3.5" />
                <span>复制多人分享链接</span>
              </button>
            )}

            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(1, "已推荐当前歌曲到房间待播")}
                className={
                  `flex cursor-pointer items-center justify-center gap-1 rounded-xl ` +
                  `py-2 text-[11px] font-medium transition disabled:opacity-40 ${subtlePillCls}`
                }
              >
                <PlusCircle className="h-3 w-3" />
                <span>推当前歌</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(3, "已为当前曲目点赞")}
                className={
                  `flex cursor-pointer items-center justify-center gap-1 rounded-xl ` +
                  `py-2 text-[11px] font-medium transition disabled:opacity-40 ${subtlePillCls}`
                }
              >
                <ThumbsUp className="h-3 w-3" />
                <span>点赞</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleOperate(4, "已请求切下一首")}
                className={
                  `flex cursor-pointer items-center justify-center gap-1 rounded-xl ` +
                  `py-2 text-[11px] font-medium transition disabled:opacity-40 ${subtlePillCls}`
                }
              >
                <SkipForward className="h-3 w-3" />
                <span>下一首</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleExit()}
                className={
                  "flex cursor-pointer items-center justify-center gap-1 rounded-xl " +
                  "bg-rose-500/10 py-2 text-[11px] font-medium text-rose-500 " +
                  "transition hover:bg-rose-500/20 disabled:opacity-40"
                }
              >
                <LogOut className="h-3 w-3" />
                <span>离开</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={loading || !auth?.logged_in}
            onClick={() => void handleCreate()}
            className={
              "ba-btn ba-accent-solid w-full cursor-pointer rounded-full py-2.5 " +
              "text-xs font-medium disabled:opacity-40"
            }
          >
            {auth?.logged_in ? "以当前播放曲目发起多人一起听" : "请先登录网易云账号"}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-4">
        {activeRoomId && (
          <div className={`${cardCls} flex flex-1 flex-col justify-between gap-3 p-5`}>
            <div className="flex items-center gap-2">
              <MessageCircle className={`h-4 w-4 ${mutedText}`} />
              <span className={`text-[13px] font-semibold ${primaryText}`}>房间聊天</span>
            </div>
            <div className="max-h-48 flex-1 space-y-2 overflow-y-auto pr-1">
              {chatRecords.length === 0 ? (
                <div className={`py-6 text-center text-[11px] ${mutedText}`}>暂无聊天消息</div>
              ) : (
                chatRecords.map((m, idx) => (
                  <div key={m.id || `${m.user_id}-${idx}`} className="text-[11.5px] leading-relaxed">
                    <span className={`font-medium ${primaryText}`}>{m.nickname || m.user_id}：</span>
                    <span className={mutedText}>{m.text}</span>
                  </div>
                ))
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSendChat();
                }}
                placeholder="说点什么..."
                className={`min-w-0 flex-1 ${inputCls}`}
              />
              <button
                type="button"
                onClick={() => void handleSendChat()}
                className={
                  "ba-btn ba-accent-solid flex h-8 w-8 shrink-0 cursor-pointer " +
                  "items-center justify-center rounded-full"
                }
                title="发送消息"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className={`${cardCls} flex flex-col justify-between gap-4 p-6`}>
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Link2 className={`h-4 w-4 ${mutedText}`} />
              <span className={`text-[13px] font-semibold ${primaryText}`}>加入多人一起听房间</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              粘贴网易云手机端 `multishare` 分享链接或房间号，直接加入多人一起听。
            </p>
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              placeholder="粘贴 multishare 分享链接或房间号..."
              className={`w-full ${inputCls}`}
            />
          </div>
          <button
            type="button"
            disabled={loading || !auth?.logged_in || joinInput.trim() === ""}
            onClick={() => void handleJoin()}
            className={
              `w-full cursor-pointer rounded-full py-2.5 text-xs font-medium ` +
              `transition disabled:opacity-40 ${subtlePillCls}`
            }
          >
            加入多人房间
          </button>
        </div>
      </div>
    </div>
  );
}
