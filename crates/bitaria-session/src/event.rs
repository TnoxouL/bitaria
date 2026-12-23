use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, SyncSender};
use std::sync::{Mutex, RwLock};

use bitaria_protocol::{
    AuthoritativeStreamFormat, DspConfig, PlayableItem, PlaybackPhase, PlaybackProgressSnapshot,
    SignalPathSnapshot,
};

use crate::error::SessionError;
use crate::source::SessionMediaSource;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionEvent {
    Progress(PlaybackProgressSnapshot),
    PreloadWindowReached {
        remaining_ms: u64,
    },
    TrackTransitioned {
        item: PlayableItem,
        format: AuthoritativeStreamFormat,
        signal_path: SignalPathSnapshot,
    },
    TrackEnded,
    StreamFailed {
        is_http_forbidden: bool,
        position_ms: u64,
        message: String,
    },
}

#[derive(Default)]
pub(crate) struct SessionEventHub {
    subscribers: Mutex<Vec<Sender<SessionEvent>>>,
}

impl SessionEventHub {
    pub(crate) fn subscribe(&self) -> Receiver<SessionEvent> {
        let (tx, rx) = mpsc::channel();
        if let Ok(mut guard) = self.subscribers.lock() {
            guard.push(tx);
        }
        rx
    }

    pub(crate) fn publish(&self, event: SessionEvent) {
        if let Ok(mut guard) = self.subscribers.lock() {
            guard.retain(|tx| tx.send(event.clone()).is_ok());
        }
    }
}

pub(crate) struct SharedSessionState {
    snapshot: RwLock<PlaybackProgressSnapshot>,
    live_position_ms: AtomicU64,
    events: SessionEventHub,
}

impl SharedSessionState {
    pub(crate) fn new(initial_signal_path: SignalPathSnapshot) -> Self {
        let initial = PlaybackProgressSnapshot {
            phase: PlaybackPhase::Idle,
            current_item: None,
            position_ms: 0,
            duration_ms: None,
            buffered_ms: None,
            queue_index: None,
            queue_len: 0,
            signal_path: initial_signal_path,
        };
        Self {
            snapshot: RwLock::new(initial),
            live_position_ms: AtomicU64::new(0),
            events: SessionEventHub::default(),
        }
    }

    pub(crate) fn read_snapshot(&self) -> PlaybackProgressSnapshot {
        let mut snap = self
            .snapshot
            .read()
            .map(|guard| guard.clone())
            .unwrap_or_else(|poisoned| poisoned.into_inner().clone());
        if matches!(snap.phase, PlaybackPhase::Playing) {
            snap.position_ms = self.live_position_ms.load(Ordering::Acquire);
        }
        snap
    }

    pub(crate) fn store_snapshot(&self, snapshot: PlaybackProgressSnapshot) {
        self.live_position_ms
            .store(snapshot.position_ms, Ordering::Release);
        match self.snapshot.write() {
            Ok(mut guard) => *guard = snapshot,
            Err(poisoned) => *poisoned.into_inner() = snapshot,
        }
    }

    pub(crate) fn store_live_position(&self, position_ms: u64) {
        self.live_position_ms.store(position_ms, Ordering::Release);
    }

    pub(crate) fn subscribe(&self) -> Receiver<SessionEvent> {
        self.events.subscribe()
    }

    pub(crate) fn publish_event(&self, event: SessionEvent) {
        self.events.publish(event);
    }
}

pub(crate) enum EngineCommand {
    LoadAndPlay {
        item: PlayableItem,
        source: SessionMediaSource,
        start_offset_ms: Option<u64>,
        reply: SyncSender<Result<(), SessionError>>,
    },
    Pause {
        reply: SyncSender<Result<(), SessionError>>,
    },
    Resume {
        reply: SyncSender<Result<(), SessionError>>,
    },
    Seek {
        target_ms: u64,
        reply: SyncSender<Result<(), SessionError>>,
    },
    Stop {
        reply: SyncSender<Result<(), SessionError>>,
    },
    PreloadNext {
        item: PlayableItem,
        source: SessionMediaSource,
        reply: SyncSender<Result<(), SessionError>>,
    },
    ClearPreload {
        reply: SyncSender<Result<(), SessionError>>,
    },
    SetQueueContext {
        queue_index: Option<usize>,
        queue_len: usize,
        reply: SyncSender<Result<(), SessionError>>,
    },
    UpdateDspConfig {
        config: DspConfig,
        reply: SyncSender<Result<(), SessionError>>,
    },
    Shutdown {
        reply: Option<SyncSender<()>>,
    },
}
