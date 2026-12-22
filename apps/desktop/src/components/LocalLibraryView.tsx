import { useMemo, useState } from "react";
import { bitariaApi } from "../api";
import type {
  LocalAlbumGroup,
  LocalLibrarySnapshot,
  LocalTrackEntry,
  PlayableItem,
} from "../types";
import {
  formatBitDepth,
  formatDurationMs,
  formatFileSize,
  formatSampleRate,
  localTrackToPlayableItem,
} from "../utils/format";
import { DiscIcon, FolderIcon, MusicNoteIcon, PlayIcon, PlusIcon, RefreshIcon, TrashIcon } from "./Icons";

type LocalSubTab = "albums" | "artists" | "tracks" | "folders";

interface LocalLibraryViewProps {
  snapshot: LocalLibrarySnapshot;
  busy: boolean;
  onAddFolder: (path: string) => Promise<void>;
  onRemoveFolder: (path: string) => Promise<void>;
  onScanLibrary: () => Promise<void>;
  onPlayLocalTracks: (tracks: LocalTrackEntry[], startIndex: number) => void;
  onPlayLocalFilePath: (path: string) => void;
  onEnqueueItem: (item: PlayableItem) => void;
  onNotice: (msg: string) => void;
}

function formatScanTime(unixMs: number | null): string {
  if (unixMs === null || unixMs <= 0) {
    return "尚未扫描";
  }
  const d = new Date(unixMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export function LocalLibraryView({
  snapshot,
  busy,
  onAddFolder,
  onRemoveFolder,
  onScanLibrary,
  onPlayLocalTracks,
  onPlayLocalFilePath,
  onEnqueueItem,
  onNotice,
}: LocalLibraryViewProps) {
  const [subTab, setSubTab] = useState<LocalSubTab>("albums");
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<string>("");
  const [manualFolderPath, setManualFolderPath] = useState<string>("");
  const [singleFilePath, setSingleFilePath] = useState<string>("");

  const selectedAlbum: LocalAlbumGroup | null = useMemo(() => {
    if (selectedAlbumKey === null) {
      return null;
    }
    return snapshot.albums.find((a) => a.key === selectedAlbumKey) ?? null;
  }, [selectedAlbumKey, snapshot.albums]);

  const artistTracks = useMemo(() => {
    if (selectedArtistName === null) {
      return [];
    }
    const lower = selectedArtistName.toLowerCase();
    return snapshot.tracks.filter((t) =>
      t.artists.some((a) => a.toLowerCase() === lower) ||
      (t.album_artist !== null && t.album_artist.toLowerCase() === lower),
    );
  }, [selectedArtistName, snapshot.tracks]);

  const filteredTracks = useMemo(() => {
    const q = trackFilter.trim().toLowerCase();
    if (q === "") {
      return snapshot.tracks;
    }
    return snapshot.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.artists.some((a) => a.toLowerCase().includes(q)) ||
        t.path.toLowerCase().includes(q),
    );
  }, [snapshot.tracks, trackFilter]);

  async function handlePickFolder() {
    try {
      const picked = await bitariaApi.pickLocalFolder();
      if (picked !== null && picked.trim() !== "") {
        await onAddFolder(picked);
      } else {
        setSubTab("folders");
        onNotice("未选择系统目录，可在下方手动输入本地音乐目录路径");
      }
    } catch (err: unknown) {
      onNotice(`选择目录失败: ${String(err)}`);
    }
  }

  async function handlePickSingleFile() {
    try {
      const picked = await bitariaApi.pickLocalAudioFile();
      if (picked !== null) {
        setSingleFilePath(picked);
      }
    } catch (err: unknown) {
      onNotice(`选择音频文件失败: ${String(err)}`);
    }
  }

  function handleEnqueueTracks(tracks: LocalTrackEntry[]) {
    for (const track of tracks) {
      onEnqueueItem(localTrackToPlayableItem(track));
    }
  }

  function renderTrackRow(track: LocalTrackEntry, idx: number, list: LocalTrackEntry[]) {
    const rateLabel =
      track.sample_rate_hz !== null ? formatSampleRate(track.sample_rate_hz) : "--";
    const depthLabel = track.bit_depth !== null ? formatBitDepth(track.bit_depth) : "--";
    return (
      <div
        key={track.path}
        className="group flex items-center gap-3 rounded-lg px-3 py-2 text-xs transition hover:bg-white/5"
      >
        <span className="w-7 shrink-0 text-center tabular-nums font-mono text-[11px] text-zinc-500">
          {track.track_number ?? idx + 1}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium text-zinc-100">{track.title}</span>
            <span
              className={
                "shrink-0 rounded border border-teal-500/30 bg-teal-500/10 " +
                "px-1.5 py-0.5 font-mono text-[9px] uppercase text-teal-300"
              }
            >
              {track.format}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-zinc-400">
            {track.artists.join(" / ") || "未知艺人"} · {track.album || "未知专辑"}
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-2 tabular-nums font-mono text-[11px] text-zinc-400 md:flex">
          <span>
            {rateLabel} / {depthLabel}
          </span>
          <span className="text-zinc-600">·</span>
          <span>{formatFileSize(track.file_size_bytes)}</span>
        </div>

        <span className="w-12 shrink-0 text-right tabular-nums font-mono text-[11px] text-zinc-400">
          {formatDurationMs(track.duration_ms)}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onPlayLocalTracks(list, idx)}
            className={
              "ba-btn flex items-center gap-1 rounded-full bg-white px-3 py-1 " +
              "text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200"
            }
          >
            <PlayIcon size={11} />
            <span>播放</span>
          </button>
          <button
            type="button"
            onClick={() => onEnqueueItem(localTrackToPlayableItem(track))}
            className={
              "ba-btn rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] " +
              "text-zinc-300 hover:bg-white/[0.14]"
            }
          >
            + 队列
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="border-b border-[var(--ba-border-subtle)] px-8 pb-5 pt-7">
        <div className="mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
              LOCAL · LOSSLESS ARCHIVE
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">本地无损曲库</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 tabular-nums text-xs text-zinc-400">
              <span>{snapshot.tracks.length} 首曲目</span>
              <span>·</span>
              <span>{snapshot.albums.length} 张专辑</span>
              <span>·</span>
              <span>{snapshot.artists.length} 位歌手</span>
              <span>·</span>
              <span>上次扫描: {formatScanTime(snapshot.last_scan_unix_ms)}</span>
              {snapshot.skipped_files.length > 0 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-300">
                  跳过 {snapshot.skipped_files.length} 项
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePickFolder()}
              className={
                "flex items-center gap-1.5 rounded-lg border border-white/10 " +
                "bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition " +
                "hover:bg-zinc-800 disabled:opacity-40"
              }
            >
              <PlusIcon size={14} />
              <span>添加文件夹</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onScanLibrary()}
              className={
                "flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 " +
                "text-xs font-medium text-white transition hover:bg-sky-500 disabled:opacity-40"
              }
            >
              <RefreshIcon size={13} className={busy ? "animate-spin" : ""} />
              <span>{busy ? "扫描中..." : "立即扫描"}</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-lg border border-white/8 bg-zinc-900/70 p-1 text-xs">
            {(
              [
                { id: "albums", label: "专辑网格" },
                { id: "artists", label: "歌手聚合" },
                { id: "tracks", label: "全部曲目" },
                { id: "folders", label: `文件夹管理 (${snapshot.folders.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSubTab(item.id);
                  if (item.id !== "albums") {
                    setSelectedAlbumKey(null);
                  }
                  if (item.id !== "artists") {
                    setSelectedArtistName(null);
                  }
                }}
                className={`rounded-md px-3 py-1 transition ${
                  subTab === item.id
                    ? "bg-sky-600 font-medium text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex min-w-72 flex-1 items-center gap-1.5 md:max-w-md">
            <input
              type="text"
              value={singleFilePath}
              onChange={(e) => setSingleFilePath(e.target.value)}
              placeholder="快速播放单曲 .flac / .wav / .ncm 路径..."
              className={
                "min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 " +
                "px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 outline-none " +
                "focus:border-sky-500/50"
              }
            />
            <button
              type="button"
              onClick={() => void handlePickSingleFile()}
              className={
                "rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 " +
                "text-[11px] text-zinc-300 hover:bg-zinc-800"
              }
            >
              浏览
            </button>
            <button
              type="button"
              disabled={singleFilePath.trim() === ""}
              onClick={() => onPlayLocalFilePath(singleFilePath.trim())}
              className={
                "rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-medium " +
                "text-white hover:bg-emerald-500 disabled:opacity-40"
              }
            >
              直放
            </button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-6">
        {subTab === "albums" && (
          selectedAlbum !== null ? (
            <div className="space-y-4">
              <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
                <div className="flex items-center gap-4">
                  <div
                    className={
                      "flex h-20 w-20 shrink-0 items-center justify-center rounded-xl " +
                      "bg-zinc-900 text-sky-400 ring-1 ring-white/10"
                    }
                  >
                    <DiscIcon size={34} />
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelectedAlbumKey(null)}
                      className="mb-1 text-xs text-sky-400 hover:underline"
                    >
                      ← 返回本地专辑网格
                    </button>
                    <h2 className="text-base font-semibold text-zinc-100">{selectedAlbum.title}</h2>
                    <div className="mt-1 tabular-nums text-xs text-zinc-400">
                      {selectedAlbum.album_artist ?? "群星 / 未知艺人"} ·{" "}
                      {selectedAlbum.track_count} 首 ·{" "}
                      {formatDurationMs(selectedAlbum.total_duration_ms)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayLocalTracks(selectedAlbum.tracks, 0)}
                    className={
                      "flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 " +
                      "text-xs font-medium text-white hover:bg-sky-500"
                    }
                  >
                    <PlayIcon size={13} />
                    <span>播放整张专辑</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEnqueueTracks(selectedAlbum.tracks)}
                    className={
                      "rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 " +
                      "text-xs text-zinc-200 hover:bg-zinc-800"
                    }
                  >
                    全部加入队列
                  </button>
                </div>
              </div>

              <div className="surface-card divide-y divide-white/5 rounded-xl p-2">
                {selectedAlbum.tracks.map((track, idx) =>
                  renderTrackRow(track, idx, selectedAlbum.tracks),
                )}
              </div>
            </div>
          ) : snapshot.albums.length === 0 ? (
            <div
              className={
                "surface-card flex flex-col items-center justify-center rounded-xl " +
                "p-10 text-center text-xs text-zinc-400"
              }
            >
              <FolderIcon size={32} className="mb-3 text-zinc-600" />
              <p>本地曲库暂无专辑，请先添加本地音乐目录并扫描</p>
              <button
                type="button"
                onClick={() => setSubTab("folders")}
                className="mt-3 rounded-lg bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500"
              >
                前往配置文件夹
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {snapshot.albums.map((alb) => (
                <button
                  key={alb.key}
                  type="button"
                  onClick={() => setSelectedAlbumKey(alb.key)}
                  className={
                    "surface-card group flex flex-col rounded-xl p-3.5 text-left " +
                    "transition hover:border-sky-500/40 hover:bg-zinc-900/90"
                  }
                >
                  <div
                    className={
                      "mb-3 flex aspect-square w-full items-center justify-center " +
                      "rounded-lg bg-zinc-900 text-zinc-600 ring-1 ring-white/6 " +
                      "transition group-hover:text-sky-400"
                    }
                  >
                    <DiscIcon size={40} />
                  </div>
                  <div className="truncate text-xs font-semibold text-zinc-100">{alb.title}</div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {alb.album_artist ?? "未知艺人"}
                  </div>
                  <div className="mt-1.5 tabular-nums text-[10px] text-zinc-500">
                    {alb.track_count} 首 · {formatDurationMs(alb.total_duration_ms)}
                  </div>
                </button>
              ))}
            </div>
          )
        )}

        {subTab === "artists" && (
          <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            <div className="surface-card max-h-[540px] space-y-1 overflow-y-auto rounded-xl p-2">
              {snapshot.artists.length === 0 ? (
                <div className="p-4 text-center text-xs text-zinc-500">暂无本地歌手数据</div>
              ) : (
                snapshot.artists.map((artist) => {
                  const active = selectedArtistName === artist.name;
                  return (
                    <button
                      key={artist.name}
                      type="button"
                      onClick={() => setSelectedArtistName(artist.name)}
                      className={
                        `flex w-full items-center justify-between rounded-lg px-3 py-2 ` +
                        `text-left text-xs transition ${
                          active
                            ? "bg-sky-500/15 font-medium text-sky-300 ring-1 ring-sky-500/25"
                            : "text-zinc-300 hover:bg-white/5"
                        }`
                      }
                    >
                      <span className="truncate">{artist.name}</span>
                      <span className="ml-2 shrink-0 tabular-nums text-[10px] text-zinc-500">
                        {artist.album_count} 专 / {artist.track_count} 首
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="surface-card rounded-xl p-3">
              {selectedArtistName === null ? (
                <div className="flex h-48 items-center justify-center text-xs text-zinc-500">
                  从左侧选择一位歌手查看本地曲目
                </div>
              ) : (
                <div>
                  <div className="mb-3 flex items-center justify-between border-b border-white/8 px-2 pb-2.5">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-100">{selectedArtistName}</h3>
                      <div className="tabular-nums text-[11px] text-zinc-400">
                        共 {artistTracks.length} 首本地曲目
                      </div>
                    </div>
                    {artistTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onPlayLocalTracks(artistTracks, 0)}
                        className={
                          "flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 " +
                          "text-xs font-medium text-white hover:bg-sky-500"
                        }
                      >
                        <PlayIcon size={12} />
                        <span>播放全部</span>
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-white/5">
                    {artistTracks.map((track, idx) => renderTrackRow(track, idx, artistTracks))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === "tracks" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                value={trackFilter}
                onChange={(e) => setTrackFilter(e.target.value)}
                placeholder="筛选本地曲目标题、艺人、专辑或路径..."
                className={
                  "w-full max-w-md rounded-lg border border-white/10 bg-[#111114] " +
                  "px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-sky-500/50"
                }
              />
              {filteredTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onPlayLocalTracks(filteredTracks, 0)}
                  className={
                    "flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 " +
                    "py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                  }
                >
                  <PlayIcon size={12} />
                  <span>播放当前列表 ({filteredTracks.length})</span>
                </button>
              )}
            </div>

            <div className="surface-card divide-y divide-white/5 rounded-xl p-2">
              {filteredTracks.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
                  <MusicNoteIcon size={15} />
                  <span>无匹配的本地曲目</span>
                </div>
              ) : (
                filteredTracks.map((track, idx) => renderTrackRow(track, idx, filteredTracks))
              )}
            </div>
          </div>
        )}

        {subTab === "folders" && (
          <div className="space-y-4">
            <div className="surface-card rounded-xl p-4 text-xs">
              <h3 className="text-sm font-semibold text-zinc-100">已配置扫描目录</h3>
              <p className="mt-1 text-[11px] text-zinc-400">
                支持 .flac、.ncm、.wav、.alac、.m4a、.mp3、.ogg、.ape、.dsf、.aiff、.aac、.wv
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const p = manualFolderPath.trim();
                  if (p !== "") {
                    void onAddFolder(p).then(() => setManualFolderPath(""));
                  }
                }}
                className="mt-3 flex gap-2"
              >
                <input
                  type="text"
                  value={manualFolderPath}
                  onChange={(e) => setManualFolderPath(e.target.value)}
                  placeholder="输入本地音乐目录绝对路径，例如 D:\\Music 或 /home/user/Music"
                  className={
                    "min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 " +
                    "px-3 py-2 font-mono text-xs text-zinc-100 outline-none " +
                    "focus:border-sky-500/50"
                  }
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePickFolder()}
                  className={
                    "rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 " +
                    "text-zinc-200 hover:bg-zinc-800"
                  }
                >
                  浏览目录
                </button>
                <button
                  type="submit"
                  disabled={busy || manualFolderPath.trim() === ""}
                  className={
                    "rounded-lg bg-sky-600 px-4 py-2 font-medium text-white " +
                    "hover:bg-sky-500 disabled:opacity-40"
                  }
                >
                  添加并扫描
                </button>
              </form>

              <div className="mt-4 space-y-2">
                {snapshot.folders.length === 0 ? (
                  <div className="rounded-lg border border-white/8 bg-zinc-900/40 p-4 text-center text-zinc-500">
                    尚未添加任何本地目录
                  </div>
                ) : (
                  snapshot.folders.map((folder) => (
                    <div
                      key={folder}
                      className={
                        "flex items-center justify-between gap-3 rounded-lg " +
                        "border border-white/8 bg-zinc-900/60 px-3 py-2.5"
                      }
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <FolderIcon size={15} className="shrink-0 text-sky-400" />
                        <span className="truncate font-mono text-zinc-200">{folder}</span>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRemoveFolder(folder)}
                        className={
                          "flex shrink-0 items-center gap-1 rounded-md border " +
                          "border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] " +
                          "text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
                        }
                      >
                        <TrashIcon size={12} />
                        <span>移除</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            {snapshot.skipped_files.length > 0 && (
              <div className="surface-card rounded-xl p-4 text-xs">
                <h3 className="font-semibold text-amber-300">
                  扫描跳过项诊断 ({snapshot.skipped_files.length})
                </h3>
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto font-mono text-[11px] text-zinc-400">
                  {snapshot.skipped_files.map((item, idx) => (
                    <div key={`${item}-${idx}`} className="truncate">
                      {item}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
