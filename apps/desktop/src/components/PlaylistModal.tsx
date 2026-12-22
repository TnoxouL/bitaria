import { useEffect, useState } from "react";
import { bitariaApi } from "../api";
import type { AuthSessionStatus, PlaylistSummary, TrackSummary } from "../types";
import { CloseIcon, LockIcon, MusicNoteIcon, PlusIcon } from "./Icons";

export type PlaylistModalState =
  | { mode: "create" }
  | { mode: "edit"; playlist: PlaylistSummary }
  | { mode: "delete"; playlist: PlaylistSummary }
  | { mode: "add_track"; tracks: TrackSummary[] }
  | null;

interface PlaylistModalProps {
  modal: PlaylistModalState;
  auth: AuthSessionStatus | null;
  playlists: PlaylistSummary[];
  onClose: () => void;
  onSwitchToCreate: () => void;
  onCreated: (created: PlaylistSummary) => void;
  onUpdated: (id: string, name: string, description: string | null) => void;
  onDeleted: (id: string) => void;
  onTracksAdded: (playlistId: string, trackCount: number) => void;
  onNotice: (msg: string) => void;
}

export function PlaylistModal({
  modal,
  auth,
  playlists,
  onClose,
  onSwitchToCreate,
  onCreated,
  onUpdated,
  onDeleted,
  onTracksAdded,
  onNotice,
}: PlaylistModalProps) {
  const [name, setName] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [privacy, setPrivacy] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (modal === null) {
      return;
    }
    if (modal.mode === "create") {
      setName("");
      setDescription("");
      setPrivacy(false);
    } else if (modal.mode === "edit") {
      setName(modal.playlist.title);
      setDescription(modal.playlist.description ?? "");
    }
  }, [modal]);

  if (modal === null) {
    return null;
  }

  const userId = auth?.logged_in ? auth.user_id : null;
  const ownedPlaylists =
    userId !== null ? playlists.filter((pl) => pl.creator_id === userId) : [];

  async function handleCreate() {
    const trimmed = name.trim();
    if (trimmed === "") {
      onNotice("请输入歌单名称");
      return;
    }
    setBusy(true);
    try {
      const created = await bitariaApi.playlistCreate(trimmed, privacy);
      onCreated(created);
      onNotice(`已创建歌单: ${created.title}`);
      onClose();
    } catch (err: unknown) {
      onNotice(`创建歌单失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdate(playlist: PlaylistSummary) {
    const trimmed = name.trim();
    if (trimmed === "") {
      onNotice("歌单名称不能为空");
      return;
    }
    const descTrimmed = description.trim();
    const nextDesc = descTrimmed !== "" ? descTrimmed : null;
    setBusy(true);
    try {
      await bitariaApi.playlistUpdate(playlist.id, trimmed, nextDesc);
      onUpdated(playlist.id, trimmed, nextDesc);
      onNotice(`已更新歌单: ${trimmed}`);
      onClose();
    } catch (err: unknown) {
      onNotice(`更新歌单失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(playlist: PlaylistSummary) {
    setBusy(true);
    try {
      await bitariaApi.playlistDelete(playlist.id);
      onDeleted(playlist.id);
      onNotice(`已删除歌单: ${playlist.title}`);
      onClose();
    } catch (err: unknown) {
      onNotice(`删除歌单失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTracks(targetPlaylist: PlaylistSummary, tracks: TrackSummary[]) {
    const ids = tracks.map((t) => t.id).filter((id) => id.trim() !== "");
    if (ids.length === 0) {
      return;
    }
    setBusy(true);
    try {
      await bitariaApi.playlistTracksModify(targetPlaylist.id, ids, true);
      onTracksAdded(targetPlaylist.id, ids.length);
      onNotice(`已将 ${ids.length} 首曲目收藏到 "${targetPlaylist.title}"`);
      onClose();
    } catch (err: unknown) {
      onNotice(`收藏到歌单失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div className="surface-card w-full max-w-md rounded-2xl p-5 shadow-2xl shadow-black/90">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">
            {modal.mode === "create" && "新建歌单"}
            {modal.mode === "edit" && "编辑歌单信息"}
            {modal.mode === "delete" && "确认删除歌单"}
            {modal.mode === "add_track" && `收藏到歌单 (${modal.tracks.length} 首)`}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {modal.mode === "create" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreate();
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className="mb-1.5 block text-zinc-400">歌单名称</label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="输入新建歌单标题..."
                className={
                  "w-full rounded-lg border border-white/10 bg-zinc-950 " +
                  "px-3 py-2 text-zinc-100 outline-none focus:border-sky-500/60"
                }
              />
            </div>

            <label
              className={
                "flex cursor-pointer items-center gap-2 rounded-lg border " +
                "border-white/8 bg-zinc-900/50 px-3 py-2 text-zinc-300"
              }
            >
              <input
                type="checkbox"
                checked={privacy}
                onChange={(e) => setPrivacy(e.target.checked)}
                className="accent-sky-500"
              />
              <LockIcon size={13} className="text-zinc-400" />
              <span>设为隐私歌单（仅自己可见）</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-zinc-300 hover:bg-white/5"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy || name.trim() === ""}
                className={
                  "rounded-lg bg-sky-600 px-4 py-1.5 font-medium text-white " +
                  "hover:bg-sky-500 disabled:opacity-40"
                }
              >
                {busy ? "创建中..." : "创建歌单"}
              </button>
            </div>
          </form>
        )}

        {modal.mode === "edit" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleUpdate(modal.playlist);
            }}
            className="space-y-3 text-xs"
          >
            <div>
              <label className="mb-1.5 block text-zinc-400">歌单名称</label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={
                  "w-full rounded-lg border border-white/10 bg-zinc-950 " +
                  "px-3 py-2 text-zinc-100 outline-none focus:border-sky-500/60"
                }
              />
            </div>

            <div>
              <label className="mb-1.5 block text-zinc-400">歌单简介</label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="填写歌单简介（可选）..."
                className={
                  "w-full resize-none rounded-lg border border-white/10 bg-zinc-950 " +
                  "px-3 py-2 text-zinc-100 outline-none focus:border-sky-500/60"
                }
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-zinc-300 hover:bg-white/5"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy || name.trim() === ""}
                className={
                  "rounded-lg bg-sky-600 px-4 py-1.5 font-medium text-white " +
                  "hover:bg-sky-500 disabled:opacity-40"
                }
              >
                {busy ? "保存中..." : "保存更改"}
              </button>
            </div>
          </form>
        )}

        {modal.mode === "delete" && (
          <div className="space-y-4 text-xs">
            <p className="leading-relaxed text-zinc-300">
              确定要永久删除歌单{" "}
              <span className="font-semibold text-zinc-100">“{modal.playlist.title}”</span> 吗？
              该操作不可恢复。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-zinc-300 hover:bg-white/5"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDelete(modal.playlist)}
                className={
                  "rounded-lg bg-rose-600 px-4 py-1.5 font-medium text-white " +
                  "hover:bg-rose-500 disabled:opacity-40"
                }
              >
                {busy ? "删除中..." : "确认删除"}
              </button>
            </div>
          </div>
        )}

        {modal.mode === "add_track" && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-white/8 bg-zinc-900/60 px-3 py-2 text-zinc-300">
              <span className="text-zinc-500">目标曲目：</span>
              <span className="font-medium text-zinc-100">
                {modal.tracks.length === 1
                  ? `${modal.tracks[0].title} — ${modal.tracks[0].artists.join(" / ")}`
                  : `${modal.tracks[0]?.title ?? ""} 等 ${modal.tracks.length} 首曲目`}
              </span>
            </div>

            {ownedPlaylists.length > 0 ? (
              <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
                {ownedPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAddTracks(pl, modal.tracks)}
                    className={
                      "flex w-full items-center gap-3 rounded-lg border border-white/6 " +
                      "bg-zinc-900/70 px-3 py-2 text-left transition " +
                      "hover:border-sky-500/40 hover:bg-zinc-800"
                    }
                  >
                    {pl.cover_url ? (
                      <img src={pl.cover_url} alt="" className="h-9 w-9 rounded object-cover" />
                    ) : (
                      <div
                        className={
                          "flex h-9 w-9 items-center justify-center rounded " +
                          "bg-zinc-800 text-zinc-500"
                        }
                      >
                        <MusicNoteIcon size={15} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-zinc-100">{pl.title}</div>
                      <div className="mt-0.5 tabular-nums text-[11px] text-zinc-500">
                        {pl.track_count} 首曲目
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-white/8 bg-zinc-900/40 p-4 text-center text-zinc-400">
                {auth?.logged_in
                  ? "暂无自建歌单，请先创建一个歌单。"
                  : "请先在设置页登录网易云账号后再收藏曲目到歌单。"}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onSwitchToCreate}
                className={
                  "flex items-center gap-1 rounded-lg border border-sky-500/30 " +
                  "bg-sky-500/10 px-3 py-1.5 text-sky-300 hover:bg-sky-500/20"
                }
              >
                <PlusIcon size={13} />
                <span>新建歌单</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-zinc-300 hover:bg-white/5"
              >
                关闭
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
