use serde::{Deserialize, Serialize};

use crate::audio::SignalPathSnapshot;
use crate::catalog::TrackSummary;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "source_type", rename_all = "snake_case")]
pub enum PlayableItem {
    LocalFile { path: String, title: Option<String> },
    ProviderTrack { track: TrackSummary },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum PlaybackPhase {
    Idle,
    Loading,
    Playing,
    Paused,
    Stopped,
    Failed { message: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayMode {
    #[default]
    Sequential,
    RepeatAll,
    RepeatOne,
    Shuffle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaybackProgressSnapshot {
    pub phase: PlaybackPhase,
    pub current_item: Option<PlayableItem>,
    pub position_ms: u64,
    pub duration_ms: Option<u64>,
    #[serde(default)]
    pub buffered_ms: Option<u64>,
    pub queue_index: Option<usize>,
    pub queue_len: usize,
    pub signal_path: SignalPathSnapshot,
}
