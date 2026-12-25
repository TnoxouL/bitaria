import type { AuthSessionStatus, PlaylistDetail, PlaylistSummary, TrackSummary } from "../types";

const AUTH_PREFIX = "bitaria.offline.auth.v1.";
const PLAYLISTS_KEY = "bitaria.offline.playlists.v1";

export function saveOfflineAuth(key: string, status: AuthSessionStatus): void {
  if (!key || !status.logged_in) return;
  try {
    window.localStorage.setItem(`${AUTH_PREFIX}${key}`, JSON.stringify(status));
  } catch {
    void 0;
  }
}

export function loadOfflineAuth(key: string): AuthSessionStatus | null {
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(`${AUTH_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionStatus;
    return parsed && typeof parsed.logged_in === "boolean" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearOfflineAuth(key: string): void {
  if (!key) return;
  try {
    window.localStorage.removeItem(`${AUTH_PREFIX}${key}`);
  } catch {
    void 0;
  }
}
const TRACKS_PREFIX = "bitaria.offline.playlist_tracks.v1.";
const TRACKS_INDEX_KEY = "bitaria.offline.playlist_tracks_index.v1";
const MAX_CACHED_PLAYLISTS = 12;

export function saveOfflinePlaylists(playlists: PlaylistSummary[]): void {
  try {
    window.localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    void 0;
  }
}

export function loadOfflinePlaylists(): PlaylistSummary[] {
  try {
    const raw = window.localStorage.getItem(PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PlaylistSummary[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflinePlaylistTracks(playlistId: string, tracks: TrackSummary[]): void {
  if (!playlistId || tracks.length === 0) return;
  try {
    const rawIdx = window.localStorage.getItem(TRACKS_INDEX_KEY);
    const prevIdx: string[] = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const nextIdx = [playlistId, ...prevIdx.filter((id) => id !== playlistId)];
    while (nextIdx.length > MAX_CACHED_PLAYLISTS) {
      const removed = nextIdx.pop();
      if (removed) window.localStorage.removeItem(`${TRACKS_PREFIX}${removed}`);
    }
    window.localStorage.setItem(`${TRACKS_PREFIX}${playlistId}`, JSON.stringify(tracks));
    window.localStorage.setItem(TRACKS_INDEX_KEY, JSON.stringify(nextIdx));
  } catch {
    void 0;
  }
}

export function loadOfflinePlaylistTracks(playlistId: string): TrackSummary[] {
  if (!playlistId) return [];
  try {
    const raw = window.localStorage.getItem(`${TRACKS_PREFIX}${playlistId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as TrackSummary[]) : [];
  } catch {
    return [];
  }
}

export function loadOfflinePlaylistDetail(
  playlistId: string,
  knownPlaylists: PlaylistSummary[],
): PlaylistDetail | null {
  const tracks = loadOfflinePlaylistTracks(playlistId);
  if (tracks.length === 0) return null;
  const summary =
    knownPlaylists.find((p) => p.id === playlistId) ??
    loadOfflinePlaylists().find((p) => p.id === playlistId);
  if (!summary) return null;
  return {
    summary: { ...summary, track_count: tracks.length },
    tracks,
  };
}
