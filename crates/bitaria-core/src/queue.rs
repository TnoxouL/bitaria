use bitaria_protocol::{
    AuthSessionStatus, PlayMode, PlayableItem, PlaybackProgressSnapshot, SignalPathSnapshot,
};
use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};

use crate::config::PlaybackSettings;
use crate::error::CoreError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QueueSnapshot {
    pub items: Vec<PlayableItem>,
    pub current_index: Option<usize>,
    #[serde(default)]
    pub play_mode: PlayMode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MediaKeyAction {
    PlayPause,
    NextTrack,
    PrevTrack,
    Stop,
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
    SettingsChanged {
        settings: PlaybackSettings,
    },
    CoreError {
        message: String,
    },
}

pub fn build_shuffle_order(len: usize, anchor: Option<usize>) -> Vec<usize> {
    if len == 0 {
        return Vec::new();
    }
    let valid_anchor = anchor.filter(|&idx| idx < len);
    let mut rest: Vec<usize> = (0..len).filter(|&idx| Some(idx) != valid_anchor).collect();
    let mut rng = rand::thread_rng();
    rest.shuffle(&mut rng);
    if let Some(first) = valid_anchor {
        let mut order = Vec::with_capacity(len);
        order.push(first);
        order.extend(rest);
        order
    } else {
        rest
    }
}

pub fn resolve_auto_next_index(
    mode: PlayMode,
    queue_len: usize,
    current_index: Option<usize>,
    shuffle_order: &[usize],
) -> Option<usize> {
    if queue_len == 0 {
        return None;
    }
    let cur = current_index?;
    if cur >= queue_len {
        return None;
    }
    match mode {
        PlayMode::Sequential => (cur + 1 < queue_len).then_some(cur + 1),
        PlayMode::RepeatAll => Some((cur + 1) % queue_len),
        PlayMode::RepeatOne => Some(cur),
        PlayMode::Shuffle => {
            if shuffle_order.len() == queue_len
                && let Some(pos) = shuffle_order.iter().position(|&idx| idx == cur)
            {
                return Some(shuffle_order[(pos + 1) % queue_len]);
            }
            Some((cur + 1) % queue_len)
        }
    }
}

pub fn resolve_manual_next_index(
    mode: PlayMode,
    queue_len: usize,
    current_index: Option<usize>,
    shuffle_order: &[usize],
) -> Result<usize, CoreError> {
    if queue_len == 0 {
        return Err(CoreError::EmptyQueue);
    }
    let Some(cur) = current_index else {
        return Ok(
            if mode == PlayMode::Shuffle && shuffle_order.len() == queue_len {
                shuffle_order[0]
            } else {
                0
            },
        );
    };
    match mode {
        PlayMode::Sequential => {
            if cur + 1 < queue_len {
                Ok(cur + 1)
            } else {
                Err(CoreError::QueueIndexOutOfBounds {
                    index: cur + 1,
                    len: queue_len,
                })
            }
        }
        PlayMode::RepeatAll | PlayMode::RepeatOne => Ok((cur + 1) % queue_len),
        PlayMode::Shuffle => {
            if shuffle_order.len() == queue_len
                && let Some(pos) = shuffle_order.iter().position(|&idx| idx == cur)
            {
                return Ok(shuffle_order[(pos + 1) % queue_len]);
            }
            Ok((cur + 1) % queue_len)
        }
    }
}

pub fn resolve_manual_prev_index(
    mode: PlayMode,
    queue_len: usize,
    current_index: Option<usize>,
    shuffle_order: &[usize],
) -> Result<usize, CoreError> {
    if queue_len == 0 {
        return Err(CoreError::EmptyQueue);
    }
    let Some(cur) = current_index else {
        return Ok(
            if mode == PlayMode::Shuffle && shuffle_order.len() == queue_len {
                shuffle_order[0]
            } else {
                0
            },
        );
    };
    match mode {
        PlayMode::Sequential => Ok(cur.saturating_sub(1)),
        PlayMode::RepeatAll | PlayMode::RepeatOne => {
            Ok(if cur == 0 { queue_len - 1 } else { cur - 1 })
        }
        PlayMode::Shuffle => {
            if shuffle_order.len() == queue_len
                && let Some(pos) = shuffle_order.iter().position(|&idx| idx == cur)
            {
                let prev_pos = if pos == 0 { queue_len - 1 } else { pos - 1 };
                return Ok(shuffle_order[prev_pos]);
            }
            Ok(if cur == 0 { queue_len - 1 } else { cur - 1 })
        }
    }
}
