import { useCallback, useEffect, useRef, useState } from "react";
import { bitariaApi } from "../api";
import type {
  AuthSessionStatus,
  ListenTogetherRoomInfo,
  ListenTogetherStatus,
  ListenTogetherSyncPlaylist,
  ListenTogetherUser,
  PlaybackProgressSnapshot,
  QueueSnapshot,
} from "../types";

export interface ListenTogetherSessionHandle {
  status: ListenTogetherStatus | null;
  createdRoom: ListenTogetherRoomInfo | null;
  activeRoomId: string | null;
  users: ListenTogetherUser[];
  shareUrl: string | null;
  syncCount: number;
  lastSyncAt: number | null;
  syncPlaylist: ListenTogetherSyncPlaylist | null;
  followPartner: boolean;
  loading: boolean;
  setFollowPartner: (next: boolean) => void;
  refreshStatus: () => Promise<void>;
  createRoom: () => Promise<void>;
  joinRoom: (rawInput: string, manualInviterId?: string) => Promise<boolean>;
  syncCurrentQueue: () => Promise<void>;
  pullRoomQueue: () => Promise<void>;
  endRoom: () => Promise<void>;
}

interface UseListenTogetherOptions {
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  onNotice: (msg: string) => void;
}

export function parseListenTogetherInvite(raw: string): { roomId: string; inviterId: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { roomId: "", inviterId: "" };
  }
  try {
    const parsed = new URL(trimmed);
    const roomId = parsed.searchParams.get("roomId") ?? parsed.searchParams.get("room_id") ?? "";
    const inviterId =
      parsed.searchParams.get("inviterId") ?? parsed.searchParams.get("inviterUid") ?? "";
    if (roomId !== "") {
      return { roomId, inviterId };
    }
  } catch {
    void 0;
  }
  const roomMatch = /(?:roomId|room_id)=([^&\s]+)/i.exec(trimmed);
  const inviterMatch = /(?:inviterId|inviterUid)=([^&\s]+)/i.exec(trimmed);
  if (roomMatch !== null) {
    return {
      roomId: decodeURIComponent(roomMatch[1]),
      inviterId: inviterMatch !== null ? decodeURIComponent(inviterMatch[1]) : "",
    };
  }
  return { roomId: trimmed, inviterId: "" };
}

export function useListenTogetherSession({
  auth,
  progress,
  queue,
  onNotice,
}: UseListenTogetherOptions): ListenTogetherSessionHandle {
  const [status, setStatus] = useState<ListenTogetherStatus | null>(null);
  const [createdRoom, setCreatedRoom] = useState<ListenTogetherRoomInfo | null>(null);
  const [syncCount, setSyncCount] = useState<number>(0);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [syncPlaylist, setSyncPlaylist] = useState<ListenTogetherSyncPlaylist | null>(null);
  const [followPartner, setFollowPartner] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);

  const clientSeqRef = useRef<number>(1);
  const lastReportedRef = useRef<{
    roomId: string;
    songId: string;
    playStatus: string;
    positionMs: number;
    atMs: number;
  } | null>(null);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const refreshStatus = useCallback(async () => {
    if (!auth?.logged_in) {
      setStatus(null);
      setCreatedRoom(null);
      setSyncPlaylist(null);
      return;
    }
    try {
      const next = await bitariaApi.listenTogetherStatus();
      setStatus(next);
      if (!next.in_room && createdRoom !== null && next.room_id === null) {
        setCreatedRoom(null);
      }
    } catch {
      void 0;
    }
  }, [auth?.logged_in, createdRoom]);

  useEffect(() => {
    void refreshStatus();
  }, [auth?.logged_in]);

  const activeRoomId = status?.in_room ? status.room_id : (createdRoom?.room_id ?? null);

  useEffect(() => {
    if (activeRoomId === null || !auth?.logged_in) {
      lastReportedRef.current = null;
      return;
    }
    const pollRoom = () => {
      void bitariaApi
        .listenTogetherStatus()
        .then((next) => {
          setStatus(next);
          if (!next.in_room) {
            setCreatedRoom(null);
            setSyncPlaylist(null);
          }
        })
        .catch(() => {});
      void bitariaApi
        .listenTogetherSyncPlaylistGet(activeRoomId)
        .then((pl) => {
          setSyncPlaylist(pl);
        })
        .catch(() => {});
    };
    const timer = window.setInterval(pollRoom, 4500);
    return () => window.clearInterval(timer);
  }, [activeRoomId, auth?.logged_in]);

  useEffect(() => {
    if (activeRoomId === null || !auth?.logged_in) {
      return;
    }
    const sendHeartbeat = () => {
      const cur = progressRef.current;
      const songId =
        cur.current_item?.source_type === "provider_track" ? cur.current_item.track.id : "";
      if (songId === "") {
        return;
      }
      const playStatus = cur.phase.state === "playing" ? "PLAY" : "PAUSE";
      void bitariaApi
        .listenTogetherHeartbeat(activeRoomId, songId, playStatus, cur.position_ms)
        .then(() => {
          setSyncCount((c) => c + 1);
          setLastSyncAt(Date.now());
        })
        .catch(() => {});
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 15000);
    return () => window.clearInterval(timer);
  }, [activeRoomId, auth?.logged_in]);

  useEffect(() => {
    if (activeRoomId === null || !auth?.logged_in) {
      return;
    }
    const songId =
      progress.current_item?.source_type === "provider_track"
        ? progress.current_item.track.id
        : "";
    if (songId === "") {
      return;
    }
    const playStatus = progress.phase.state === "playing" ? "PLAY" : "PAUSE";
    const now = Date.now();
    const prev = lastReportedRef.current;

    if (prev === null || prev.roomId !== activeRoomId) {
      lastReportedRef.current = {
        roomId: activeRoomId,
        songId,
        playStatus,
        positionMs: progress.position_ms,
        atMs: now,
      };
      return;
    }

    let commandType: string | null = null;
    if (prev.songId !== songId) {
      commandType = "GOTO";
    } else if (prev.playStatus !== playStatus) {
      commandType = playStatus === "PLAY" ? "PLAY" : "PAUSE";
    } else {
      const elapsed = prev.playStatus === "PLAY" ? Math.max(0, now - prev.atMs) : 0;
      const expectedPos = prev.positionMs + elapsed;
      if (Math.abs(progress.position_ms - expectedPos) > 3200) {
        commandType = "SEEK";
      }
    }

    lastReportedRef.current = {
      roomId: activeRoomId,
      songId,
      playStatus,
      positionMs: progress.position_ms,
      atMs: now,
    };

    if (commandType !== null) {
      const seq = String(clientSeqRef.current++);
      void bitariaApi
        .listenTogetherPlayCommand(
          activeRoomId,
          commandType,
          progress.position_ms,
          playStatus,
          prev.songId,
          songId,
          seq,
        )
        .then(() => {
          setSyncCount((c) => c + 1);
          setLastSyncAt(Date.now());
        })
        .catch(() => {});
    }
  }, [activeRoomId, auth?.logged_in, progress.current_item, progress.phase.state, progress.position_ms]);

  const createRoom = useCallback(async () => {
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
  }, [auth?.logged_in, onNotice, refreshStatus]);

  const joinRoom = useCallback(
    async (rawInput: string, manualInviterId = ""): Promise<boolean> => {
      if (!auth?.logged_in) {
        onNotice("请先登录网易云账号后再加入一起听");
        return false;
      }
      const parsed = parseListenTogetherInvite(rawInput);
      const roomId = parsed.roomId;
      const inviterId = manualInviterId.trim() !== "" ? manualInviterId.trim() : parsed.inviterId;
      if (roomId === "") {
        onNotice("请输入房间号或粘贴网易云一起听邀请链接");
        return false;
      }
      setLoading(true);
      try {
        const checked = await bitariaApi.listenTogetherRoomCheck(roomId);
        const resolvedInviter = inviterId !== "" ? inviterId : (checked.creator_id ?? "");
        if (resolvedInviter === "") {
          onNotice("缺少邀请人 ID（inviterId），请粘贴完整分享链接或补充邀请人 ID");
          return false;
        }
        await bitariaApi.listenTogetherAccept(roomId, resolvedInviter);
        setCreatedRoom(checked);
        await refreshStatus();
        onNotice(`已加入一起听房间 ${roomId}`);
        return true;
      } catch (err: unknown) {
        onNotice(`加入一起听房间失败: ${String(err)}`);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [auth?.logged_in, onNotice, refreshStatus],
  );

  const syncCurrentQueue = useCallback(async () => {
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
      const uid =
        auth?.user_id !== null && auth?.user_id !== undefined ? String(auth.user_id) : "";
      await bitariaApi.listenTogetherSyncListCommand(
        activeRoomId,
        "REPLACE",
        uid,
        String(Date.now()),
        songIds,
        songIds,
      );
      setLastSyncAt(Date.now());
      onNotice(`已同步当前播放队列 (${songIds.length} 首) 到一起听房间`);
    } catch (err: unknown) {
      onNotice(`同步队列失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [activeRoomId, auth?.user_id, onNotice, queue.items]);

  const pullRoomQueue = useCallback(async () => {
    if (activeRoomId === null) {
      return;
    }
    setLoading(true);
    try {
      const pl = await bitariaApi.listenTogetherSyncPlaylistGet(activeRoomId);
      setSyncPlaylist(pl);
      onNotice(`已获取房间同步队列（共 ${pl.song_ids.length} 首）`);
    } catch (err: unknown) {
      onNotice(`获取房间队列失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [activeRoomId, onNotice]);

  const endRoom = useCallback(async () => {
    if (activeRoomId === null) {
      return;
    }
    setLoading(true);
    try {
      await bitariaApi.listenTogetherEnd(activeRoomId);
      setCreatedRoom(null);
      setSyncPlaylist(null);
      setStatus(null);
      await refreshStatus();
      onNotice("已退出并结束一起听房间");
    } catch (err: unknown) {
      onNotice(`结束一起听失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [activeRoomId, onNotice, refreshStatus]);

  const users = status?.users ?? [];
  const shareUrl =
    createdRoom?.share_url ??
    (activeRoomId !== null
      ? `https://st.music.163.com/listen-together/share/?roomId=${encodeURIComponent(activeRoomId)}`
      : null);

  return {
    status,
    createdRoom,
    activeRoomId,
    users,
    shareUrl,
    syncCount,
    lastSyncAt,
    syncPlaylist,
    followPartner,
    loading,
    setFollowPartner,
    refreshStatus,
    createRoom,
    joinRoom,
    syncCurrentQueue,
    pullRoomQueue,
    endRoom,
  };
}
