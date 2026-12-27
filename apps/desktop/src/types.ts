export type SampleBitDepth = "pcm16" | "pcm24" | "pcm32";

export type NavView =
  | "home"
  | "daily"
  | "recommend"
  | "toplists"
  | "search"
  | "roaming"
  | "fm"
  | "podcast"
  | "recent"
  | "cloud"
  | "playlists"
  | "local"
  | "downloads"
  | "settings"
  | "comments"
  | "together"
  | "playlist_detail";

export type AudioQualityTier =
  | "standard"
  | "higher"
  | "exhigh"
  | "lossless"
  | "hires"
  | "jyeffect"
  | "sky"
  | "vivid"
  | "dolby"
  | "jymaster";

export type HostOperatingState =
  | "silent_bypass_bit_perfect"
  | "soft_limited_mixing"
  | "focus_exclusive"
  | "gaming_bypass"
  | "offline_shared_fallback";

export type OutputRouteKind =
  | { kind: "external_host_bit_perfect" }
  | { kind: "external_host_rate_adapted"; integer_divisor: boolean }
  | { kind: "windows_shared_fallback" };

export type SourceOriginTag =
  | { kind: "official_original" }
  | { kind: "free_trial_preview"; start_ms: number; end_ms: number }
  | { kind: "unblocked_third_party_replacement" };

export interface AuthoritativeStreamFormat {
  sample_rate_hz: number;
  valid_bits: number;
  bit_depth: SampleBitDepth;
  channels: number;
  codec_name: string;
  duration_ms: number | null;
}

export type PeqFilterType = "peaking" | "low_shelf" | "high_shelf" | "low_pass" | "high_pass";

export interface PeqBand {
  enabled: boolean;
  filter_type: PeqFilterType;
  freq_hz: number;
  gain_db: number;
  q: number;
}

export type CrossfeedMode = "off" | "default" | "chu_moy" | "jan_meier";
export type ReplayGainMode = "off" | "track" | "album";

export interface ReplayGainInfo {
  track_gain_db: number | null;
  track_peak: number | null;
  album_gain_db: number | null;
  album_peak: number | null;
}

export interface ReplayGainScanReport {
  scanned: number;
  skipped: number;
  failed: number;
  written_tags: number;
}

export interface DspConfig {
  enabled: boolean;
  active_preset_id: string | null;
  preamp_db: number;
  headroom_db: number;
  balance: number;
  limiter_enabled: boolean;
  dither_enabled: boolean;
  peq_enabled: boolean;
  peq_bands: PeqBand[];
  crossfeed_mode: CrossfeedMode;
  replay_gain_mode: ReplayGainMode;
  replay_gain_preamp_db: number;
  replay_gain_fallback_db: number;
  replay_gain_prevent_clipping: boolean;
  bass_boost_db: number;
  treble_boost_db: number;
  stereo_width: number;
  mono_downmix: boolean;
}

export interface DspSignalSummary {
  active: boolean;
  internal_precision_bits: number;
  active_nodes: string[];
}

export interface DspPreset {
  id: string;
  name: string;
  category: string;
  builtin: boolean;
  config: DspConfig;
}

export interface AutoEqImportResult {
  preamp_db: number;
  bands: PeqBand[];
  skipped_lines: number;
}

export interface AutoEqHeadphoneEntry {
  name: string;
  source: string;
  rel_path: string;
}

export interface SignalPathSnapshot {
  requested_quality: AudioQualityTier | null;
  source_origin: SourceOriginTag;
  authoritative_format: AuthoritativeStreamFormat | null;
  hardware_sample_rate_hz: number | null;
  output_route: OutputRouteKind;
  host_state: HostOperatingState;
  external_host_connected: boolean;
  stream_generation: number;
  dsp?: DspSignalSummary;
  host_diagnostic?: string | null;
}

export interface AuthSessionStatus {
  logged_in: boolean;
  user_id: number | null;
  nickname: string | null;
  avatar_url: string | null;
  vip_type: number | null;
  vip_icon_url?: string | null;
  vip_dynamic_icon_url?: string | null;
  vip_label?: string | null;
}

export interface QrLoginTicket {
  unikey: string;
  qr_url: string;
}

export type QrPollState =
  | { status: "expired" }
  | { status: "waiting_scan" }
  | { status: "waiting_confirm"; nickname: string | null }
  | { status: "authorized"; cookie_snapshot: string };

export type SearchCategory = "track" | "album" | "artist" | "playlist" | "podcast";

export interface TrackSummary {
  id: string;
  provider_id: string;
  title: string;
  artists: string[];
  artist_ids: string[];
  album: string;
  album_id: string | null;
  cover_url: string | null;
  duration_ms: number | null;
  is_cloud: boolean;
  is_podcast: boolean;
  requires_vip?: boolean;
}

export interface DisplayTrackItem {
  primary: TrackSummary;
  alternates: TrackSummary[];
  badges: string[];
}

export interface PlaylistSummary {
  id: string;
  provider_id?: string;
  title: string;
  cover_url: string | null;
  track_count: number;
  creator_name: string | null;
  description?: string | null;
  creator_id?: number | null;
}

export interface PlaylistDetail {
  summary: PlaylistSummary;
  tracks: TrackSummary[];
}

export interface SearchPage {
  tracks: TrackSummary[];
  playlists: PlaylistSummary[];
  total: number;
  has_more: boolean;
}

export interface LyricBundle {
  original_lrc: string;
  translated_lrc: string | null;
  romanized_lrc: string | null;
  word_by_word_yrc: string | null;
  word_translated_lrc: string | null;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artists: string[];
  cover_url: string | null;
  publish_time_ms: number | null;
  track_count: number;
}

export interface AlbumDetail {
  summary: AlbumSummary;
  description: string | null;
  tracks: TrackSummary[];
}

export interface ArtistSummary {
  id: string;
  name: string;
  avatar_url: string | null;
  brief_desc: string | null;
  music_count: number;
  album_count: number;
}

export interface ArtistDetail {
  artist: ArtistSummary;
  hot_tracks: TrackSummary[];
  albums: AlbumSummary[];
}

export type CommentResourceType = "track" | "playlist" | "album" | "podcast";

export type CommentSortOrder = "hot" | "latest" | "recommend";

export interface CommentReplyRef {
  user_id: number;
  nickname: string;
  content: string;
}

export interface CommentItem {
  comment_id: string;
  user_id: number;
  nickname: string;
  avatar_url: string | null;
  content: string;
  time_ms: number;
  liked_count: number;
  liked?: boolean;
  reply_count: number;
  ip_location?: string | null;
  vip_icon_url?: string | null;
  be_replied?: CommentReplyRef | null;
}

export interface CommentPage {
  comments: CommentItem[];
  total: number;
  has_more: boolean;
  cursor: string | null;
}

export interface CommentFloorPage {
  owner_comment: CommentItem | null;
  comments: CommentItem[];
  total: number;
  has_more: boolean;
  next_time_ms: number | null;
}

export interface TrackQualityOption {
  tier: AudioQualityTier;
  sample_rate_hz: number | null;
  bitrate_bps: number | null;
  size_bytes: number | null;
  is_ai_remaster: boolean;
}

export interface ListenTogetherUser {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  role: string | null;
}

export interface ListenTogetherRoomInfo {
  room_id: string;
  creator_id: string | null;
  room_type: string | null;
  status: string | null;
  joinable: boolean;
  share_url: string;
}

export interface ListenTogetherStatus {
  in_room: boolean;
  room_id: string | null;
  creator_id: string | null;
  status: string | null;
  users: ListenTogetherUser[];
}

export interface ListenTogetherSyncPlaylist {
  room_id: string;
  song_ids: string[];
  version: string | null;
}

export interface DesktopLyricsState {
  visible: boolean;
  locked: boolean;
}

export interface AudioAssociationStatus {
  supported: boolean;
  available_extensions: string[];
  registered_extensions: string[];
}

export type PlayMode = "sequential" | "repeat_all" | "repeat_one" | "shuffle";

export type PlayableItem =
  | { source_type: "local_file"; path: string; title: string | null }
  | { source_type: "provider_track"; track: TrackSummary };

export type PlaybackPhase =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "playing" }
  | { state: "paused" }
  | { state: "stopped" }
  | { state: "failed"; message: string };

export interface PlaybackProgressSnapshot {
  phase: PlaybackPhase;
  current_item: PlayableItem | null;
  position_ms: number;
  duration_ms: number | null;
  buffered_ms?: number | null;
  queue_index: number | null;
  queue_len: number;
  signal_path: SignalPathSnapshot;
}

export interface QueueSnapshot {
  items: PlayableItem[];
  current_index: number | null;
  play_mode: PlayMode;
}

export interface PlaybackSettings {
  quality_tier: AudioQualityTier;
  allow_unblock: boolean;
  scrobble_enabled: boolean;
  play_mode: PlayMode;
  show_ai_qualities: boolean;
  close_to_tray: boolean;
  global_media_keys_enabled: boolean;
  remember_last_session: boolean;
  auto_play_on_startup: boolean;
  double_click_replaces_queue: boolean;
  audio_cache_max_mb: number;
  reduce_motion: boolean;
  ui_font_family: string;
  download_dir?: string;
  download_naming_format?: string;
  local_folders: string[];
}

export interface PersistedPluginsState {
  active_theme_id: string | null;
  active_slot_ids: Record<string, string>;
  custom_themes: unknown[];
  plugin_settings?: Record<string, Record<string, unknown>>;
  suspended_by_layout?: Record<string, string>;
}

export interface StoragePathsInfo {
  config_dir: string;
  plugins_dir: string;
  audio_cache_dir: string;
  download_dir: string;
  logs_dir: string;
  audio_cache_bytes: number;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  release_name: string;
  release_url: string;
  download_url: string;
  asset_name: string | null;
  published_at: string | null;
  release_notes: string;
}

export interface ProviderCapabilities {
  daily_signin: boolean;
  cloud_drive: boolean;
  heartbeat_mode: boolean;
  personal_roaming: boolean;
  listen_together: boolean;
  comments: boolean;
  qr_login: boolean;
}

export interface RhythmSnapshot {
  beat_phase: number;
  bpm: number;
  beat_pulse: number;
  beat_confidence: number;
  tempo_changing: boolean;
  vocal_level: number;
  energy: number;
  frame_seq: number;
}

export interface AudioSpectrumFrame {
  bands: number[];
  peak_left: number;
  peak_right: number;
  active: boolean;
  rhythm?: RhythmSnapshot;
}

export interface BeatGridSnapshot {
  track_key: string;
  status: "pending" | "partial" | "complete" | "failed";
  tempo_kind: "fixed" | "variable";
  bpm: number;
  bpm_min: number;
  bpm_max: number;
  analyzed_duration_ms: number;
  beat_times_ms: number[];
}

export interface InstalledFeaturePackage {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  repo?: string;
  cover?: string;
  enabledByDefault: boolean;
  settingsSchema: unknown[];
  packagePath: string;
}

export interface InstalledSkinPackage {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  colorScheme: "dark" | "light";
  tokens?: Record<string, string> | null;
  darkTokens?: Record<string, string> | null;
  lightTokens?: Record<string, string> | null;
  css?: string | null;
  packagePath: string;
}

export interface AudioProviderStatus {
  provider_id: string;
  display_name: string;
  version?: string | null;
  enabled: boolean;
  installed?: boolean;
  package_path?: string | null;
  is_primary: boolean;
  has_cookie: boolean;
  accent_color?: string;
  scan_hint?: string;
  capabilities?: ProviderCapabilities;
}

export interface DownloadDirChangeResult {
  download_dir: string;
  migrated_files: number;
  settings: PlaybackSettings;
  local_library: LocalLibrarySnapshot;
}

export interface LocalTrackEntry {
  path: string;
  title: string;
  artists: string[];
  album: string;
  album_artist: string | null;
  track_number: number | null;
  disc_number: number | null;
  year: number | null;
  duration_ms: number | null;
  format: string;
  sample_rate_hz: number | null;
  bit_depth: number | null;
  channels: number | null;
  file_size_bytes: number;
  cover_data_url?: string | null;
  replay_gain?: ReplayGainInfo | null;
  cue_start_ms?: number | null;
  cue_end_ms?: number | null;
  cue_sheet_path?: string | null;
}

export interface LocalAlbumGroup {
  key: string;
  title: string;
  album_artist: string | null;
  track_count: number;
  total_duration_ms: number;
  tracks: LocalTrackEntry[];
}

export interface LocalArtistGroup {
  name: string;
  track_count: number;
  album_count: number;
}

export interface LocalLibrarySnapshot {
  folders: string[];
  tracks: LocalTrackEntry[];
  albums: LocalAlbumGroup[];
  artists: LocalArtistGroup[];
  last_scan_unix_ms: number | null;
  skipped_files: string[];
}

export interface InitialWorkbenchState {
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  settings: PlaybackSettings;
}

export type CoreEvent =
  | { event: "progress"; snapshot: PlaybackProgressSnapshot }
  | {
      event: "track_changed";
      item: PlayableItem;
      queue_index: number | null;
      queue_len: number;
      signal_path: SignalPathSnapshot;
    }
  | { event: "stream_recovered"; item: PlayableItem; position_ms: number }
  | { event: "auth_changed"; status: AuthSessionStatus }
  | { event: "settings_changed"; settings: PlaybackSettings }
  | { event: "core_error"; message: string };
