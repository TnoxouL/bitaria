import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AlbumDetail,
  ArtistDetail,
  AudioQualityTier,
  AuthSessionStatus,
  CommentFloorPage,
  CommentPage,
  CommentResourceType,
  CommentSortOrder,
  CoreEvent,
  InitialWorkbenchState,
  LyricBundle,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  PlaylistDetail,
  PlaylistSummary,
  QrLoginTicket,
  QrPollState,
  QueueSnapshot,
  SearchCategory,
  SearchPage,
  TrackQualityOption,
  TrackSummary,
} from "./types";

export function subscribeCoreEvents(handler: (event: CoreEvent) => void): Promise<UnlistenFn> {
  return listen<CoreEvent>("bitaria://event", (ev) => {
    handler(ev.payload);
  });
}

export const bitariaApi = {
  getInitialState: (): Promise<InitialWorkbenchState> => invoke("get_initial_state"),
  qrCreate: (): Promise<QrLoginTicket> => invoke("qr_create"),
  qrPoll: (unikey: string): Promise<QrPollState> => invoke("qr_poll", { unikey }),
  authStatus: (): Promise<AuthSessionStatus> => invoke("auth_status"),
  authRefresh: (): Promise<string> => invoke("auth_refresh"),
  authLogout: (): Promise<void> => invoke("auth_logout"),
  importCookies: (cookieSnapshot: string): Promise<void> =>
    invoke("import_cookies", { cookieSnapshot }),
  setQualityTier: (tier: AudioQualityTier): Promise<PlaybackSettings> =>
    invoke("set_quality_tier", { tier }),
  setAllowUnblock: (allowUnblock: boolean): Promise<PlaybackSettings> =>
    invoke("set_allow_unblock", { allowUnblock }),
  searchCatalog: (
    keywords: string,
    category: SearchCategory,
    limit: number,
    offset: number,
  ): Promise<SearchPage> => invoke("search_catalog", { keywords, category, limit, offset }),
  userPlaylists: (
    uid: string | null,
    limit: number,
    offset: number,
  ): Promise<PlaylistSummary[]> => invoke("user_playlists", { uid, limit, offset }),
  playlistDetail: (id: string): Promise<PlaylistDetail> => invoke("playlist_detail", { id }),
  dailyRecommend: (): Promise<TrackSummary[]> => invoke("daily_recommend"),
  personalFm: (): Promise<TrackSummary[]> => invoke("personal_fm"),
  cloudTracks: (limit: number, offset: number): Promise<SearchPage> =>
    invoke("cloud_tracks", { limit, offset }),
  podcastEpisodes: (
    radioId: string,
    limit: number,
    offset: number,
  ): Promise<TrackSummary[]> => invoke("podcast_episodes", { radioId, limit, offset }),
  getLyric: (id: string, isCloud: boolean): Promise<LyricBundle> =>
    invoke("get_lyric", { id, isCloud }),
  replaceQueueAndPlay: (
    items: PlayableItem[],
    startIndex: number,
  ): Promise<PlaybackProgressSnapshot> =>
    invoke("replace_queue_and_play", { items, startIndex }),
  enqueueItem: (item: PlayableItem): Promise<QueueSnapshot> => invoke("enqueue_item", { item }),
  playLocalFile: (path: string): Promise<PlaybackProgressSnapshot> =>
    invoke("play_local_file", { path }),
  pickLocalAudioFile: (): Promise<string | null> => invoke("pick_local_audio_file"),
  playQueueIndex: (index: number): Promise<PlaybackProgressSnapshot> =>
    invoke("play_queue_index", { index }),
  nextTrack: (): Promise<PlaybackProgressSnapshot> => invoke("next_track"),
  prevTrack: (): Promise<PlaybackProgressSnapshot> => invoke("prev_track"),
  pausePlayback: (): Promise<PlaybackProgressSnapshot> => invoke("pause_playback"),
  resumePlayback: (): Promise<PlaybackProgressSnapshot> => invoke("resume_playback"),
  seekPlayback: (targetMs: number): Promise<PlaybackProgressSnapshot> =>
    invoke("seek_playback", { targetMs }),
  stopPlayback: (): Promise<PlaybackProgressSnapshot> => invoke("stop_playback"),
  trackLike: (id: string, like: boolean): Promise<void> => invoke("track_like", { id, like }),
  likedIds: (uid: string | null): Promise<string[]> => invoke("liked_ids", { uid }),
  playlistSubscribe: (id: string, subscribe: boolean): Promise<void> =>
    invoke("playlist_subscribe", { id, subscribe }),
  intelligenceList: (
    songId: string,
    playlistId: string,
    startSongId: string | null,
    count: number,
  ): Promise<TrackSummary[]> =>
    invoke("intelligence_list", { songId, playlistId, startSongId, count }),
  recommendPlaylists: (): Promise<PlaylistSummary[]> => invoke("recommend_playlists"),
  toplists: (): Promise<PlaylistSummary[]> => invoke("toplists"),
  artistDetail: (id: string, limit: number): Promise<ArtistDetail> =>
    invoke("artist_detail", { id, limit }),
  albumDetail: (id: string): Promise<AlbumDetail> => invoke("album_detail", { id }),
  recentTracks: (limit: number): Promise<TrackSummary[]> => invoke("recent_tracks", { limit }),
  subscribedPodcasts: (limit: number, offset: number): Promise<PlaylistSummary[]> =>
    invoke("subscribed_podcasts", { limit, offset }),
  personalRoaming: (): Promise<TrackSummary[]> => invoke("personal_roaming"),
  commentList: (
    resourceType: CommentResourceType,
    resourceId: string,
    sort: CommentSortOrder,
    pageNo: number,
    pageSize: number,
    cursor: string | null,
  ): Promise<CommentPage> =>
    invoke("comment_list", { resourceType, resourceId, sort, pageNo, pageSize, cursor }),
  commentFloor: (
    resourceType: CommentResourceType,
    resourceId: string,
    parentCommentId: string,
    limit: number,
    timeMs: number,
  ): Promise<CommentFloorPage> =>
    invoke("comment_floor", { resourceType, resourceId, parentCommentId, limit, timeMs }),
  getTrackQualities: (id: string): Promise<TrackQualityOption[]> =>
    invoke("get_track_qualities", { id }),
};
