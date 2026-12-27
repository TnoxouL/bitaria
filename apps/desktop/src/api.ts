import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AlbumDetail,
  ArtistDetail,
  AudioAssociationStatus,
  AudioProviderStatus,
  AudioQualityTier,
  AudioSpectrumFrame,
  BeatGridSnapshot,
  AuthSessionStatus,
  AutoEqHeadphoneEntry,
  AutoEqImportResult,
  CommentFloorPage,
  CommentPage,
  CommentResourceType,
  CommentSortOrder,
  CoreEvent,
  DesktopLyricsState,
  DownloadDirChangeResult,
  DspConfig,
  DspPreset,
  InitialWorkbenchState,
  InstalledFeaturePackage,
  InstalledSkinPackage,
  ListenTogetherRoomInfo,
  ListenTogetherStatus,
  ListenTogetherSyncPlaylist,
  LocalLibrarySnapshot,
  LyricBundle,
  PersistedPluginsState,
  PlayMode,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  PlaylistDetail,
  PlaylistSummary,
  QrLoginTicket,
  QrPollState,
  QueueSnapshot,
  ReplayGainScanReport,
  SearchCategory,
  SearchPage,
  StoragePathsInfo,
  TrackQualityOption,
  TrackSummary,
  UpdateCheckResult,
} from "./types";

export function subscribeCoreEvents(handler: (event: CoreEvent) => void): Promise<UnlistenFn> {
  return listen<CoreEvent>("bitaria://event", (ev) => {
    handler(ev.payload);
  });
}

export function subscribeLyricUpdates(handler: (lyric: LyricBundle) => void): Promise<UnlistenFn> {
  return listen<LyricBundle>("bitaria://lyric", (ev) => {
    handler(ev.payload);
  });
}

export function subscribeDesktopLyricsState(
  handler: (state: DesktopLyricsState) => void,
): Promise<UnlistenFn> {
  return listen<DesktopLyricsState>("bitaria://desktop-lyrics-state", (ev) => {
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
  setScrobbleEnabled: (enabled: boolean): Promise<PlaybackSettings> =>
    invoke("set_scrobble_enabled", { enabled }),
  setPlayMode: (mode: PlayMode): Promise<PlaybackSettings> => invoke("set_play_mode", { mode }),
  setShowAiQualities: (enabled: boolean): Promise<PlaybackSettings> =>
    invoke("set_show_ai_qualities", { enabled }),
  setCloseToTray: (enabled: boolean): Promise<PlaybackSettings> =>
    invoke("set_close_to_tray", { enabled }),
  setGlobalMediaKeysEnabled: (enabled: boolean): Promise<PlaybackSettings> =>
    invoke("set_global_media_keys_enabled", { enabled }),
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
  replaceUpcomingQueue: (items: PlayableItem[]): Promise<QueueSnapshot> =>
    invoke("replace_upcoming_queue", { items }),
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
  playlistCreate: (name: string, privacy: boolean): Promise<PlaylistSummary> =>
    invoke("playlist_create", { name, privacy }),
  playlistUpdate: (id: string, name: string, description: string | null): Promise<void> =>
    invoke("playlist_update", { id, name, description }),
  playlistDelete: (id: string): Promise<void> => invoke("playlist_delete", { id }),
  playlistTracksModify: (
    playlistId: string,
    trackIds: string[],
    add: boolean,
  ): Promise<void> => invoke("playlist_tracks_modify", { playlistId, trackIds, add }),
  getLocalLibrary: (): Promise<LocalLibrarySnapshot> => invoke("get_local_library"),
  addLocalFolder: (path: string): Promise<LocalLibrarySnapshot> =>
    invoke("add_local_folder", { path }),
  removeLocalFolder: (path: string): Promise<LocalLibrarySnapshot> =>
    invoke("remove_local_folder", { path }),
  scanLocalLibrary: (): Promise<LocalLibrarySnapshot> => invoke("scan_local_library"),
  pickLocalFolder: (): Promise<string | null> => invoke("pick_local_folder"),
  quitApp: (): Promise<void> => invoke("quit_app"),
  personalFmMode: (
    mode: string,
    subMode: string | null,
    limit: number,
  ): Promise<TrackSummary[]> => invoke("personal_fm_mode", { mode, subMode, limit }),
  fmTrash: (id: string): Promise<void> => invoke("fm_trash", { id }),
  listenTogetherStatus: (): Promise<ListenTogetherStatus> => invoke("listen_together_status"),
  listenTogetherRoomCreate: (): Promise<ListenTogetherRoomInfo> =>
    invoke("listen_together_room_create"),
  listenTogetherRoomCheck: (roomId: string): Promise<ListenTogetherRoomInfo> =>
    invoke("listen_together_room_check", { roomId }),
  listenTogetherAccept: (roomId: string, inviterId: string): Promise<void> =>
    invoke("listen_together_accept", { roomId, inviterId }),
  listenTogetherHeartbeat: (
    roomId: string,
    songId: string,
    playStatus: string,
    progressMs: number,
  ): Promise<void> =>
    invoke("listen_together_heartbeat", { roomId, songId, playStatus, progressMs }),
  listenTogetherPlayCommand: (
    roomId: string,
    commandType: string,
    progressMs: number,
    playStatus: string,
    formerSongId: string,
    targetSongId: string,
    clientSeq: string,
  ): Promise<void> =>
    invoke("listen_together_play_command", {
      roomId,
      commandType,
      progressMs,
      playStatus,
      formerSongId,
      targetSongId,
      clientSeq,
    }),
  listenTogetherSyncListCommand: (
    roomId: string,
    commandType: string,
    userId: string,
    version: string,
    displayList: string[],
    randomList: string[],
  ): Promise<void> =>
    invoke("listen_together_sync_list_command", {
      roomId,
      commandType,
      userId,
      version,
      displayList,
      randomList,
    }),
  listenTogetherSyncPlaylistGet: (roomId: string): Promise<ListenTogetherSyncPlaylist> =>
    invoke("listen_together_sync_playlist_get", { roomId }),
  listenTogetherEnd: (roomId: string): Promise<void> => invoke("listen_together_end", { roomId }),
  windowMinimize: (): Promise<void> => invoke("window_minimize"),
  windowToggleMaximize: (): Promise<boolean> => invoke("window_toggle_maximize"),
  windowIsMaximized: (): Promise<boolean> => invoke("window_is_maximized"),
  windowClose: (): Promise<void> => invoke("window_close"),
  windowStartDragging: (label?: string): Promise<void> =>
    invoke("window_start_dragging", { label: label ?? null }),
  toggleDesktopLyrics: (): Promise<DesktopLyricsState> => invoke("toggle_desktop_lyrics"),
  setDesktopLyricsLocked: (locked: boolean): Promise<DesktopLyricsState> =>
    invoke("set_desktop_lyrics_locked", { locked }),
  getDesktopLyricsState: (): Promise<DesktopLyricsState> => invoke("get_desktop_lyrics_state"),
  getCachedLyric: (): Promise<LyricBundle | null> => invoke("get_cached_lyric"),
  getPluginsState: (): Promise<PersistedPluginsState> => invoke("get_plugins_state"),
  savePluginsState: (state: PersistedPluginsState): Promise<void> =>
    invoke("save_plugins_state", { state }),
  getStorageInfo: (): Promise<StoragePathsInfo> => invoke("get_storage_info"),
  clearAudioCache: (): Promise<StoragePathsInfo> => invoke("clear_audio_cache"),
  setDownloadDir: (newDir: string, migrateFiles: boolean): Promise<DownloadDirChangeResult> =>
    invoke("set_download_dir", { newDir, migrateFiles }),
  updateGeneralSettings: (patch: {
    rememberLastSession?: boolean;
    autoPlayOnStartup?: boolean;
    doubleClickReplacesQueue?: boolean;
    audioCacheMaxMb?: number;
    reduceMotion?: boolean;
    uiFontFamily?: string;
    downloadNamingFormat?: string;
  }): Promise<PlaybackSettings> => invoke("update_general_settings", patch),
  dailySignin: (): Promise<{
    ok: boolean;
    already_signed: boolean;
    points: number;
    vip_signed?: boolean;
    message: string;
  }> => invoke("daily_signin"),
  cloudUpload: (
    filePath: string,
    title?: string,
    artist?: string,
    album?: string,
  ): Promise<{ ok: boolean; song_id: string; title: string; instant_match?: boolean }> =>
    invoke("cloud_upload", { filePath, title, artist, album }),
  commentAdd: (
    resourceType: CommentResourceType,
    resourceId: string,
    content: string,
  ): Promise<unknown> => invoke("comment_add", { resourceType, resourceId, content }),
  commentLike: (
    resourceType: CommentResourceType,
    resourceId: string,
    commentId: string,
    liked: boolean,
  ): Promise<{ ok: boolean; liked: boolean }> =>
    invoke("comment_like", { resourceType, resourceId, commentId, liked }),
  downloadTrack: (
    trackId: string,
    title: string,
    artist: string,
    album?: string,
    coverUrl?: string | null,
  ): Promise<string> => invoke("download_track", { trackId, title, artist, album, coverUrl }),
  fetchImageDataUrl: (url: string): Promise<string> => invoke("fetch_image_data_url", { url }),
  getAudioAssociations: (): Promise<AudioAssociationStatus> => invoke("get_audio_associations"),
  setAudioAssociations: (extensions: string[]): Promise<AudioAssociationStatus> =>
    invoke("set_audio_associations", { extensions }),
  checkForUpdates: (): Promise<UpdateCheckResult> => invoke("check_for_updates"),
  downloadAndInstallUpdate: (downloadUrl: string): Promise<void> =>
    invoke("download_and_install_update", { downloadUrl }),
  listAudioProviders: (): Promise<AudioProviderStatus[]> => invoke("list_audio_providers"),
  setAudioProviderEnabled: (
    providerId: string,
    enabled: boolean,
    cookie?: string | null,
  ): Promise<AudioProviderStatus[]> =>
    invoke("set_audio_provider_enabled", { providerId, enabled, cookie: cookie ?? null }),
  setNeteaseProviderEnabled: (enabled: boolean): Promise<AudioProviderStatus[]> =>
    invoke("set_audio_provider_enabled", { providerId: "netease", enabled, cookie: null }),
  setQqProviderEnabled: (
    enabled: boolean,
    cookie?: string | null,
  ): Promise<AudioProviderStatus[]> =>
    invoke("set_audio_provider_enabled", {
      providerId: "qqmusic",
      enabled,
      cookie: cookie ?? null,
    }),
  setPrimaryAudioProvider: (providerId: string): Promise<AudioProviderStatus[]> =>
    invoke("set_primary_audio_provider", { providerId }),
  providerQrCreate: (providerId: string): Promise<QrLoginTicket> =>
    invoke("provider_qr_create", { providerId }),
  providerQrPoll: (providerId: string, unikey: string): Promise<QrPollState> =>
    invoke("provider_qr_poll", { providerId, unikey }),
  providerAuthStatus: (providerId: string): Promise<AuthSessionStatus> =>
    invoke("provider_auth_status", { providerId }),
  providerAuthLogout: (providerId: string): Promise<void> =>
    invoke("provider_auth_logout", { providerId }),
  providerImportCookies: (providerId: string, cookieSnapshot: string): Promise<void> =>
    invoke("provider_import_cookies", { providerId, cookieSnapshot }),
  providerInvokeExtension: <T = unknown>(
    providerId: string,
    action: string,
    params: Record<string, unknown> = {},
  ): Promise<T> => invoke("provider_invoke_extension", { providerId, action, params }),
  readProviderUiBundle: (providerId: string, entryKey: string): Promise<string | null> =>
    invoke("read_provider_ui_bundle", { providerId, entryKey }),
  pickProviderPackageFile: (): Promise<string | null> => invoke("pick_provider_package_file"),
  installProviderPackage: (
    providerId: string,
    sourcePath: string,
  ): Promise<AudioProviderStatus[]> =>
    invoke("install_provider_package", { providerId, sourcePath }),
  uninstallProviderPackage: (providerId: string): Promise<AudioProviderStatus[]> =>
    invoke("uninstall_provider_package", { providerId }),
  logClientEvent: (level: string, category: string, message: string): Promise<void> =>
    invoke("log_client_event", { level, category, message }),
  openLogsDir: (): Promise<string> => invoke("open_logs_dir"),
  openExternalUrl: (url: string): Promise<void> => invoke("open_external_url", { url }),
  trayMenuHide: (): Promise<void> => invoke("tray_menu_hide"),
  trayMenuShowMain: (): Promise<void> => invoke("tray_menu_show_main"),
  trayMenuOpenSettings: (): Promise<void> => invoke("tray_menu_open_settings"),
  trayMenuQuit: (): Promise<void> => invoke("tray_menu_quit"),
  getDspConfig: (): Promise<DspConfig> => invoke("get_dsp_config"),
  getAudioSpectrum: (): Promise<AudioSpectrumFrame> => invoke("get_audio_spectrum"),
  getCurrentBeatGrid: (): Promise<BeatGridSnapshot> => invoke("get_current_beat_grid"),
  retryCurrentBeatGrid: (): Promise<void> => invoke("retry_current_beat_grid"),
  setDspConfig: (config: DspConfig): Promise<DspConfig> => invoke("set_dsp_config", { config }),
  getDspPresets: (): Promise<DspPreset[]> => invoke("get_dsp_presets"),
  saveDspPreset: (preset: DspPreset): Promise<DspPreset[]> => invoke("save_dsp_preset", { preset }),
  deleteDspPreset: (id: string): Promise<DspPreset[]> => invoke("delete_dsp_preset", { id }),
  parseAutoeqText: (text: string): Promise<AutoEqImportResult> => invoke("parse_autoeq_text", { text }),
  scanLocalReplayGain: (forceRescan = false): Promise<ReplayGainScanReport> =>
    invoke("scan_local_replay_gain", { forceRescan }),
  searchAutoeqHeadphones: (query: string): Promise<AutoEqHeadphoneEntry[]> =>
    invoke("search_autoeq_headphones", { query }),
  fetchAutoeqProfile: (relPath: string): Promise<AutoEqImportResult> =>
    invoke("fetch_autoeq_profile", { relPath }),
  listSkinPackages: (): Promise<InstalledSkinPackage[]> => invoke("list_skin_packages"),
  pickSkinPackageFile: (): Promise<string | null> => invoke("pick_skin_package_file"),
  installSkinPackage: (sourcePath: string): Promise<InstalledSkinPackage[]> =>
    invoke("install_skin_package", { sourcePath }),
  installSkinPackageFromUrl: (downloadUrl: string): Promise<InstalledSkinPackage[]> =>
    invoke("install_skin_package_from_url", { downloadUrl }),
  uninstallSkinPackage: (skinId: string): Promise<InstalledSkinPackage[]> =>
    invoke("uninstall_skin_package", { skinId }),
  listFeaturePackages: (): Promise<InstalledFeaturePackage[]> => invoke("list_feature_packages"),
  pickFeaturePackageFile: (): Promise<string | null> => invoke("pick_feature_package_file"),
  installFeaturePackage: (sourcePath: string): Promise<InstalledFeaturePackage[]> =>
    invoke("install_feature_package", { sourcePath }),
  installFeaturePackageFromUrl: (downloadUrl: string): Promise<InstalledFeaturePackage[]> =>
    invoke("install_feature_package_from_url", { downloadUrl }),
  uninstallFeaturePackage: (featureId: string): Promise<InstalledFeaturePackage[]> =>
    invoke("uninstall_feature_package", { featureId }),
  installProviderPackageFromUrl: (
    providerId: string,
    downloadUrl: string,
  ): Promise<AudioProviderStatus[]> =>
    invoke("install_provider_package_from_url", { providerId, downloadUrl }),
  pickLocalPluginFiles: (): Promise<string[]> => invoke("pick_local_plugin_files"),
  installLocalPluginPackages: (
    paths: string[],
  ): Promise<{
    installed: Array<{ id: string; name: string; level: string }>;
    skipped: Array<{ fileName: string; reason: string }>;
  }> => invoke("install_local_plugin_packages", { paths }),
};
