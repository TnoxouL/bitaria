import type { LocalLibrarySnapshot, PlaybackProgressSnapshot, PlaybackSettings } from "../types";

export const EMPTY_PROGRESS: PlaybackProgressSnapshot = {
  phase: { state: "idle" },
  current_item: null,
  position_ms: 0,
  duration_ms: null,
  buffered_ms: null,
  queue_index: null,
  queue_len: 0,
  signal_path: {
    requested_quality: null,
    source_origin: { kind: "official_original" },
    authoritative_format: null,
    hardware_sample_rate_hz: null,
    output_route: { kind: "windows_shared_fallback" },
    host_state: "offline_shared_fallback",
    external_host_connected: false,
    stream_generation: 0,
  },
};

export const DEFAULT_SETTINGS: PlaybackSettings = {
  quality_tier: "hires",
  allow_unblock: false,
  scrobble_enabled: false,
  play_mode: "sequential",
  show_ai_qualities: false,
  close_to_tray: true,
  global_media_keys_enabled: true,
  remember_last_session: true,
  auto_play_on_startup: false,
  double_click_replaces_queue: true,
  audio_cache_max_mb: 2048,
  reduce_motion: false,
  ui_font_family: "",
  local_folders: [],
};

export const EMPTY_LOCAL_LIBRARY: LocalLibrarySnapshot = {
  folders: [],
  tracks: [],
  albums: [],
  artists: [],
  last_scan_unix_ms: null,
  skipped_files: [],
};
