export type SampleBitDepth = "pcm16" | "pcm24" | "pcm32";

export type AudioQualityTier =
  | "standard"
  | "higher"
  | "exhigh"
  | "lossless"
  | "hires"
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

export interface SignalPathSnapshot {
  requested_quality: AudioQualityTier | null;
  source_origin: SourceOriginTag;
  authoritative_format: AuthoritativeStreamFormat | null;
  hardware_sample_rate_hz: number | null;
  output_route: OutputRouteKind;
  host_state: HostOperatingState;
  external_host_connected: boolean;
  stream_generation: number;
}

export interface AuthSessionStatus {
  logged_in: boolean;
  user_id: number | null;
  nickname: string | null;
  avatar_url: string | null;
  vip_type: number | null;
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
  album: string;
  cover_url: string | null;
  duration_ms: number | null;
  is_cloud: boolean;
  is_podcast: boolean;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  cover_url: string | null;
  track_count: number;
  creator_name: string | null;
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
  queue_index: number | null;
  queue_len: number;
  signal_path: SignalPathSnapshot;
}

export interface QueueSnapshot {
  items: PlayableItem[];
  current_index: number | null;
}

export interface PlaybackSettings {
  quality_tier: AudioQualityTier;
  allow_unblock: boolean;
  scrobble_enabled: boolean;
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
  | { event: "core_error"; message: string };
