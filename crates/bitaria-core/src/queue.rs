use bitaria_protocol::{
    AuthSessionStatus, PlayableItem, PlaybackProgressSnapshot, SignalPathSnapshot,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueueSnapshot {
    pub items: Vec<PlayableItem>,
    pub current_index: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum CoreEvent {
    Progress {
        snapshot: PlaybackProgressSnapshot,
    },
    TrackChanged {
        item: PlayableItem,
        queue_index: Option<usize>,
        queue_len: usize,
        signal_path: SignalPathSnapshot,
    },
    StreamRecovered {
        item: PlayableItem,
        position_ms: u64,
    },
    AuthChanged {
        status: AuthSessionStatus,
    },
    CoreError {
        message: String,
    },
}
