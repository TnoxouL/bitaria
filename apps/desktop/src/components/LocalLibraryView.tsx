import { useMemo, useState } from "react";
import {
  AudioWaveform,
  Copy,
  FileAudio,
  FolderPlus,
  HardDriveDownload,
  ListPlus,
  Play,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import { usePluginManager } from "../plugins/registry";
import { openContextMenu } from "../ui/GlobalContextMenu";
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
import { DiscIcon, FolderIcon, MusicNoteIcon, PlayIcon, TrashIcon } from "./Icons";

type LocalSubTab = "tracks" | "albums" | "artists" | "folders";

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
  if (unixMs === null || unixMs <= 0) return "尚未扫描";
  const d = new Date(unixMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const accentStyle = {
    backgroundColor: "var(--ba-accent)",
    color: "var(--ba-accent-contrast)",
  };
  const [subTab, setSubTab] = useState<LocalSubTab>("tracks");
  const [smartFilter, setSmartFilter] = useState<"all" | "hires" | "lossless" | "cue">("all");
  const [selectedAlbumKey, setSelectedAlbumKey] = useState<string | null>(null);
  const [selectedArtistName, setSelectedArtistName] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<string>("");
  const [manualFolderPath, setManualFolderPath] = useState<string>("");
  const [singleFilePath, setSingleFilePath] = useState<string>("");
  const [rgScanning, setRgScanning] = useState(false);

  async function handleScanReplayGain() {
    if (rgScanning || busy) return;
    setRgScanning(true);
    try {
      const report = await bitariaApi.scanLocalReplayGain(false);
      await onScanLibrary();
      onNotice(
        `ReplayGain 2.0 扫描完成：新扫描 ${report.scanned} 首（写入标签 ${report.written_tags} 首），跳过 ${report.skipped} 首${
          report.failed > 0 ? `，失败 ${report.failed} 首` : ""
        }`,
      );
    } catch (err: unknown) {
      onNotice(`响度扫描失败: ${String(err)}`);
    } finally {
      setRgScanning(false);
    }
  }

  const selectedAlbum: LocalAlbumGroup | null = useMemo(() => {
    if (selectedAlbumKey === null) return null;
    return snapshot.albums.find((a) => a.key === selectedAlbumKey) ?? null;
  }, [selectedAlbumKey, snapshot.albums]);

  const artistTracks = useMemo(() => {
    if (selectedArtistName === null) return [];
    const lower = selectedArtistName.toLowerCase();
    return snapshot.tracks.filter(
      (t) =>
        t.artists.some((a) => a.toLowerCase() === lower) ||
        (t.album_artist !== null && t.album_artist.toLowerCase() === lower),
    );
  }, [selectedArtistName, snapshot.tracks]);

  const isHiResTrack = (t: LocalTrackEntry) =>
    (t.sample_rate_hz ?? 0) >= 88_200 || (t.bit_depth ?? 0) >= 24;
  const isLosslessTrack = (t: LocalTrackEntry) =>
    ["flac", "wav", "alac", "ape", "dsf", "wv", "aiff", "aif"].includes(t.format.toLowerCase());
  const isCueTrack = (t: LocalTrackEntry) => t.cue_start_ms !== undefined && t.cue_start_ms !== null;

  const smartCounts = useMemo(
    () => ({
      all: snapshot.tracks.length,
      hires: snapshot.tracks.filter(isHiResTrack).length,
      lossless: snapshot.tracks.filter(isLosslessTrack).length,
      cue: snapshot.tracks.filter(isCueTrack).length,
    }),
    [snapshot.tracks],
  );

  const filteredTracks = useMemo(() => {
    const base =
      smartFilter === "hires"
        ? snapshot.tracks.filter(isHiResTrack)
        : smartFilter === "lossless"
          ? snapshot.tracks.filter(isLosslessTrack)
          : smartFilter === "cue"
            ? snapshot.tracks.filter(isCueTrack)
            : snapshot.tracks;
    const q = trackFilter.trim().toLowerCase();
    if (q === "") return base;
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.artists.some((a) => a.toLowerCase().includes(q)) ||
        t.path.toLowerCase().includes(q),
    );
  }, [snapshot.tracks, smartFilter, trackFilter]);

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
      if (picked !== null) setSingleFilePath(picked);
    } catch (err: unknown) {
      onNotice(`选择音频文件失败: ${String(err)}`);
    }
  }

  function handleEnqueueTracks(tracks: LocalTrackEntry[]) {
    for (const track of tracks) {
      onEnqueueItem(localTrackToPlayableItem(track));
    }
  }

  function renderTrackTableHeader() {
    return (
      <div
        className={
          "grid grid-cols-[36px_minmax(0,1fr)_minmax(100px,22%)_minmax(136px,22%)_52px] " +
          "items-center gap-3 border-b border-white/[0.06] px-3 pb-2 pt-1 text-[11px] font-medium text-zinc-500"
        }
      >
        <span className="text-center">#</span>
        <span>标题</span>
        <span>专辑</span>
        <span>音频规格</span>
        <span className="text-right">时长</span>
      </div>
    );
  }

  function renderTrackRow(track: LocalTrackEntry, idx: number, list: LocalTrackEntry[]) {
    const rateLabel = track.sample_rate_hz !== null ? formatSampleRate(track.sample_rate_hz) : "";
    const depthLabel = track.bit_depth !== null ? formatBitDepth(track.bit_depth) : "";
    const specText = [rateLabel, depthLabel].filter(Boolean).join(" / ");
    return (
      <div
        key={`${track.path}#${track.cue_start_ms ?? 0}#${track.track_number ?? idx}`}
        onClick={() => onPlayLocalTracks(list, idx)}
        onContextMenu={(e) => {
          e.preventDefault();
          const info = `${track.title} - ${track.artists.join(" / ") || "未知艺人"}`;
          openContextMenu({
            x: e.clientX,
            y: e.clientY,
            title: track.title,
            subtitle: `${track.format.toUpperCase()} · ${formatFileSize(track.file_size_bytes)}`,
            items: [
              { label: "立即播放", icon: Play, onSelect: () => onPlayLocalTracks(list, idx) },
              {
                label: "加入播放队列",
                icon: ListPlus,
                onSelect: () => onEnqueueItem(localTrackToPlayableItem(track)),
              },
              {
                label: "复制歌名与歌手",
                icon: Copy,
                onSelect: () =>
                  void navigator.clipboard
                    ?.writeText(info)
                    .then(() => onNotice(`已复制：${info}`))
                    .catch(() => {}),
              },
              {
                label: "复制本地文件路径",
                icon: FileAudio,
                onSelect: () =>
                  void navigator.clipboard
                    ?.writeText(track.path)
                    .then(() => onNotice("已复制本地音频文件路径"))
                    .catch(() => {}),
              },
            ],
          });
        }}
        className={
          "group grid cursor-pointer grid-cols-[36px_minmax(0,1fr)_minmax(100px,22%)_minmax(136px,22%)_52px] " +
          "items-center gap-3 rounded-xl px-3 py-2 text-xs transition hover:bg-white/[0.07]"
        }
      >
        <div className="flex h-7 w-7 items-center justify-center">
          <span className="font-mono text-[11px] tabular-nums text-zinc-500 group-hover:hidden">
            {String(track.track_number ?? idx + 1).padStart(2, "0")}
          </span>
          <Play className="hidden h-3.5 w-3.5 text-white group-hover:block" fill="currentColor" />
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
              {track.cover_data_url ? (
                <img src={track.cover_data_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-500">
                  <DiscIcon size={18} />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-medium text-zinc-100">{track.title}</span>
                {isCueTrack(track) && (
                  <span
                    className={
                      "shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold " +
                      "bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25"
                    }
                  >
                    CUE
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                {track.artists.join(" / ") || "未知艺人"}
              </div>
            </div>
          </div>

          <button
            type="button"
            title="加入播放队列"
            onClick={(e) => {
              e.stopPropagation();
              onEnqueueItem(localTrackToPlayableItem(track));
            }}
            className={
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded-full " +
              "text-zinc-400 hover:bg-white/[0.12] hover:text-white group-hover:flex"
            }
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="truncate text-zinc-400">{track.album || "未知专辑"}</span>

        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-zinc-400">
          <span
            className={
              "shrink-0 rounded-md border px-1.5 py-0.5 font-semibold uppercase " +
              (isLight
                ? "border-black/10 bg-black/[0.05] text-zinc-700"
                : "border-white/12 bg-white/[0.08] text-zinc-200")
            }
          >
            {track.format}
          </span>
          <span className="truncate">
            {specText ? `${specText} · ` : ""}
            {formatFileSize(track.file_size_bytes)}
          </span>
          {track.replay_gain?.track_gain_db != null && (
            <span
              title={
                "ReplayGain 2.0：单曲 " +
                `${track.replay_gain.track_gain_db >= 0 ? "+" : ""}` +
                `${track.replay_gain.track_gain_db.toFixed(1)} dB`
              }
              className="ba-accent-soft shrink-0 rounded px-1 py-0.5 text-[9px] font-medium"
            >
              RG {track.replay_gain.track_gain_db >= 0 ? "+" : ""}
              {track.replay_gain.track_gain_db.toFixed(1)}
            </span>
          )}
        </div>

        <span className="text-right font-mono text-[11px] tabular-nums text-zinc-400">
          {formatDurationMs(track.duration_ms)}
        </span>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="border-b border-[var(--ba-border-subtle)] px-8 pb-5 pt-6">
        <div className="mx-auto max-w-5xl space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                LOCAL &amp; DOWNLOADS
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">本地与已下载音乐</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xs tabular-nums text-zinc-400">
                <span>{snapshot.tracks.length} 首曲目</span>
                <span className="opacity-40">·</span>
                <span>{snapshot.albums.length} 张专辑</span>
                <span className="opacity-40">·</span>
                <span>{snapshot.artists.length} 位歌手</span>
                <span className="opacity-40">·</span>
                <span>上次扫描: {formatScanTime(snapshot.last_scan_unix_ms)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || rgScanning || snapshot.tracks.length === 0}
                onClick={() => void handleScanReplayGain()}
                title="按 EBU R128 标准扫描本地曲库响度并写入 ReplayGain 2.0 标签"
                className={
                  "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full bg-white/[0.07] " +
                  "px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.14] disabled:opacity-40"
                }
              >
                <AudioWaveform className={`h-3.5 w-3.5 ${rgScanning ? "animate-pulse" : ""}`} />
                <span>{rgScanning ? "响度扫描中..." : "扫描响度"}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePickFolder()}
                className={
                  "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-2 " +
                  "text-xs font-medium text-zinc-200 hover:bg-white/[0.14] disabled:opacity-40"
                }
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>添加目录</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onScanLibrary()}
                style={accentStyle}
                className={
                  "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 " +
                  "text-xs font-medium shadow-sm hover:brightness-110 disabled:opacity-40"
                }
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                <span>{busy ? "扫描中..." : "刷新曲库"}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex gap-1 rounded-full bg-white/[0.06] p-1 text-xs ring-1 ring-white/[0.08]">
              {(
                [
                  { id: "tracks", label: `全部曲目 (${snapshot.tracks.length})` },
                  { id: "albums", label: "专辑网格" },
                  { id: "artists", label: "歌手聚合" },
                  { id: "folders", label: `扫描目录 (${snapshot.folders.length})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSubTab(item.id);
                    if (item.id !== "albums") setSelectedAlbumKey(null);
                    if (item.id !== "artists") setSelectedArtistName(null);
                  }}
                  style={subTab === item.id ? accentStyle : undefined}
                  className={`ba-btn cursor-pointer rounded-full px-3.5 py-1.5 transition ${
                    subTab === item.id
                      ? "font-medium shadow-sm"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap gap-1 rounded-full bg-white/[0.04] p-1 text-[11px]">
              {(
                [
                  { id: "all", label: `全部 (${smartCounts.all})` },
                  { id: "hires", label: `Hi-Res (${smartCounts.hires})` },
                  { id: "lossless", label: `无损 (${smartCounts.lossless})` },
                  { id: "cue", label: `CUE 分轨 (${smartCounts.cue})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSmartFilter(chip.id)}
                  className={`ba-btn cursor-pointer rounded-full px-2.5 py-1 transition ${
                    smartFilter === chip.id
                      ? "ba-accent-solid font-medium shadow-sm"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div
              className={
                "flex min-w-64 flex-1 items-center gap-1.5 rounded-full bg-white/[0.05] " +
                "px-3 py-1 ring-1 ring-white/[0.09] md:max-w-md"
              }
            >
              <FileAudio className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <input
                type="text"
                value={singleFilePath}
                onChange={(e) => setSingleFilePath(e.target.value)}
                placeholder="快速直放单曲 .flac / .wav / .ncm..."
                className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
              />
              <button
                type="button"
                onClick={() => void handlePickSingleFile()}
                className={
                  "ba-btn shrink-0 cursor-pointer rounded-full bg-white/[0.08] px-2.5 py-1 " +
                  "text-[11px] text-zinc-300 hover:bg-white/[0.15]"
                }
              >
                浏览
              </button>
              <button
                type="button"
                disabled={singleFilePath.trim() === ""}
                onClick={() => onPlayLocalFilePath(singleFilePath.trim())}
                style={accentStyle}
                className={
                  "ba-btn shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11px] " +
                  "font-medium hover:brightness-110 disabled:opacity-35"
                }
              >
                直放
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-5xl">
          {subTab === "tracks" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  className={
                    "flex w-full max-w-md items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-2 " +
                    "ring-1 ring-white/[0.1] transition focus-within:ring-sky-500/50"
                  }
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <input
                    type="text"
                    value={trackFilter}
                    onChange={(e) => setTrackFilter(e.target.value)}
                    placeholder="筛选已下载或本地曲目标题、艺人、专辑..."
                    className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
                  />
                  {trackFilter !== "" && (
                    <button
                      type="button"
                      onClick={() => setTrackFilter("")}
                      className="text-zinc-500 hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {filteredTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayLocalTracks(filteredTracks, 0)}
                    style={accentStyle}
                    className={
                      "ba-btn flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full " +
                      "px-4 py-2 text-xs font-medium hover:brightness-110"
                    }
                  >
                    <PlayIcon size={12} />
                    <span>播放全部 ({filteredTracks.length})</span>
                  </button>
                )}
              </div>

              <div className="squircle-card surface-card p-2">
                {filteredTracks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-14 text-xs text-zinc-400">
                    <MusicNoteIcon size={24} className="opacity-45" />
                    <p>
                      {snapshot.tracks.length === 0
                        ? "暂未发现本地或已下载曲目，点击曲目旁的下载图标或添加本地文件夹即可开始"
                        : "没有匹配当前筛选条件的曲目"}
                    </p>
                  </div>
                ) : (
                  <div>
                    {renderTrackTableHeader()}
                    <div className="mt-1 space-y-0.5">
                      {filteredTracks.map((track, idx) => renderTrackRow(track, idx, filteredTracks))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === "albums" &&
            (selectedAlbum !== null ? (
              <div className="space-y-4">
                <div className="squircle-card surface-card flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="flex items-center gap-4">
                    <div
                      className={
                        "flex h-20 w-20 shrink-0 items-center justify-center " +
                        "rounded-2xl bg-white/[0.06] text-sky-400"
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
                      <div className="mt-1 text-xs tabular-nums text-zinc-400">
                        {selectedAlbum.album_artist ?? "群星 / 未知艺人"} · {selectedAlbum.track_count} 首 ·{" "}
                        {formatDurationMs(selectedAlbum.total_duration_ms)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayLocalTracks(selectedAlbum.tracks, 0)}
                      className={
                        "ba-btn flex items-center gap-1.5 rounded-full bg-sky-600 " +
                        "px-4 py-2 text-xs font-medium text-white hover:bg-sky-500"
                      }
                    >
                      <PlayIcon size={13} />
                      <span>播放整张专辑</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEnqueueTracks(selectedAlbum.tracks)}
                      className={
                        "ba-btn rounded-full bg-white/[0.08] px-3.5 py-2 " +
                        "text-xs text-zinc-200 hover:bg-white/[0.15]"
                      }
                    >
                      全部加入队列
                    </button>
                  </div>
                </div>

                <div className="squircle-card surface-card divide-y divide-white/[0.05] p-2">
                  {selectedAlbum.tracks.map((track, idx) => renderTrackRow(track, idx, selectedAlbum.tracks))}
                </div>
              </div>
            ) : snapshot.albums.length === 0 ? (
              <div
                className={
                  "squircle-card surface-card flex flex-col items-center justify-center " +
                  "p-12 text-center text-xs text-zinc-400"
                }
              >
                <FolderIcon size={32} className="mb-3 opacity-45" />
                <p>暂无本地专辑，下载歌曲后会自动归类或前往添加本地目录</p>
                <button
                  type="button"
                  onClick={() => setSubTab("folders")}
                  className="ba-btn mt-4 rounded-full bg-sky-600 px-4 py-2 font-medium text-white hover:bg-sky-500"
                >
                  管理扫描目录
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {snapshot.albums.map((alb) => {
                  const cover = alb.tracks.find((t) => t.cover_data_url)?.cover_data_url ?? null;
                  return (
                    <button
                      key={alb.key}
                      type="button"
                      onClick={() => setSelectedAlbumKey(alb.key)}
                      className={
                        "squircle-card surface-card group flex flex-col p-3.5 " +
                        "text-left transition hover:bg-white/[0.08]"
                      }
                    >
                      <div
                        className={
                          "mb-3 flex aspect-square w-full items-center justify-center overflow-hidden " +
                          "rounded-2xl bg-white/[0.05] text-zinc-500 transition group-hover:text-sky-400"
                        }
                      >
                        {cover ? (
                          <img src={cover} alt={alb.title} className="h-full w-full object-cover" />
                        ) : (
                          <DiscIcon size={40} />
                        )}
                      </div>
                      <div className="truncate text-xs font-semibold text-zinc-100">{alb.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {alb.album_artist ?? "未知艺人"}
                      </div>
                      <div className="mt-1.5 text-[10px] tabular-nums text-zinc-500">
                        {alb.track_count} 首 · {formatDurationMs(alb.total_duration_ms)}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}

          {subTab === "artists" && (
            <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
              <div className="squircle-card surface-card max-h-[540px] space-y-1 overflow-y-auto p-2.5">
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
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs ${
                          active
                            ? "bg-sky-500/15 font-medium text-sky-400"
                            : "text-zinc-300 hover:bg-white/[0.06]"
                        }`}
                      >
                        <span className="truncate">{artist.name}</span>
                        <span className="ml-2 shrink-0 text-[10px] tabular-nums text-zinc-500">
                          {artist.album_count} 专 / {artist.track_count} 首
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="squircle-card surface-card p-3">
                {selectedArtistName === null ? (
                  <div className="flex h-48 items-center justify-center text-xs text-zinc-500">
                    从左侧选择一位歌手查看本地曲目
                  </div>
                ) : (
                  <div>
                    <div className="mb-3 flex items-center justify-between border-b border-white/[0.08] px-2 pb-2.5">
                      <div>
                        <h3 className="text-sm font-semibold text-zinc-100">{selectedArtistName}</h3>
                        <div className="text-[11px] tabular-nums text-zinc-400">
                          共 {artistTracks.length} 首本地曲目
                        </div>
                      </div>
                      {artistTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onPlayLocalTracks(artistTracks, 0)}
                          className={
                            "ba-btn flex items-center gap-1 rounded-full bg-sky-600 " +
                            "px-3.5 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                          }
                        >
                          <PlayIcon size={12} />
                          <span>播放全部</span>
                        </button>
                      )}
                    </div>
                    <div className="divide-y divide-white/[0.05]">
                      {artistTracks.map((track, idx) => renderTrackRow(track, idx, artistTracks))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {subTab === "folders" && (
            <div className="space-y-4">
              <div className="squircle-card surface-card p-5 text-xs">
                <h3 className="text-sm font-semibold text-zinc-100">已配置扫描目录</h3>
                <p className="mt-1 text-[11px] text-zinc-400">
                  系统默认自动扫描你的下载目录（可在「设置 → 音质与缓存」修改并迁移下载路径），同时支持添加任意自定义本地无损音乐文件夹
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const p = manualFolderPath.trim();
                    if (p !== "") void onAddFolder(p).then(() => setManualFolderPath(""));
                  }}
                  className="mt-4 flex flex-wrap gap-2"
                >
                  <input
                    type="text"
                    value={manualFolderPath}
                    onChange={(e) => setManualFolderPath(e.target.value)}
                    placeholder="输入本地音乐目录路径，例如 D:\\Music"
                    className={
                      "min-w-0 flex-1 rounded-full bg-white/[0.06] px-4 py-2 font-mono text-xs " +
                      "text-zinc-100 placeholder-zinc-500 ring-1 ring-white/[0.1] outline-none " +
                      "focus:ring-sky-500/50"
                    }
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePickFolder()}
                    className="ba-btn rounded-full bg-white/[0.08] px-4 py-2 text-zinc-200 hover:bg-white/[0.15]"
                  >
                    浏览目录
                  </button>
                  <button
                    type="submit"
                    disabled={busy || manualFolderPath.trim() === ""}
                    className={
                      "ba-btn rounded-full bg-sky-600 px-4 py-2 font-medium " +
                      "text-white hover:bg-sky-500 disabled:opacity-40"
                    }
                  >
                    添加并扫描
                  </button>
                </form>

                <div className="mt-4 space-y-2">
                  {snapshot.folders.map((folder, idx) => (
                    <div
                      key={folder}
                      className={
                        "flex items-center justify-between gap-3 rounded-xl " +
                        "border border-white/[0.08] bg-white/[0.04] px-3.5 py-2.5"
                      }
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {idx === 0 ? (
                          <HardDriveDownload className="h-4 w-4 shrink-0 text-sky-400" />
                        ) : (
                          <FolderIcon size={15} className="shrink-0 text-sky-400" />
                        )}
                        <span className="truncate font-mono text-zinc-200">{folder}</span>
                        {idx === 0 && (
                          <span
                            className={
                              "shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 " +
                              "text-[10px] font-medium text-sky-400"
                            }
                          >
                            默认下载目录
                          </span>
                        )}
                      </div>
                      {idx > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onRemoveFolder(folder)}
                          className={
                            "ba-btn flex shrink-0 items-center gap-1 rounded-full bg-rose-500/12 " +
                            "px-3 py-1 text-[11px] text-rose-400 hover:bg-rose-500/20 disabled:opacity-40"
                          }
                        >
                          <TrashIcon size={12} />
                          <span>移除</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
