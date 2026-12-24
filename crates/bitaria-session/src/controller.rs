use std::net::SocketAddr;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use bitaria_dsp::{AudioSpectrumFrame, DspProcessor};
use bitaria_ncm::NcmLoopbackServer;
use bitaria_output::{AudioOutputSink, new_platform_dual_mode_output};
use bitaria_protocol::{DspConfig, PlayableItem, PlaybackPhase, PlaybackProgressSnapshot};

use crate::engine::SessionEngine;
use crate::error::SessionError;
use crate::event::{EngineCommand, SessionEvent, SharedSessionState};
use crate::source::SessionMediaSource;
use crate::track::synthesize_signal_path;

struct ControllerInner {
    cmd_tx: Sender<EngineCommand>,
    shared: Arc<SharedSessionState>,
    spectrum: Arc<Mutex<AudioSpectrumFrame>>,
    ncm_server: Arc<NcmLoopbackServer>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl ControllerInner {
    fn shutdown_worker(&self) {
        let handle_opt = match self.worker.lock() {
            Ok(mut guard) => guard.take(),
            Err(poisoned) => poisoned.into_inner().take(),
        };
        if let Some(handle) = handle_opt {
            let (tx, rx) = mpsc::sync_channel(1);
            if self
                .cmd_tx
                .send(EngineCommand::Shutdown { reply: Some(tx) })
                .is_ok()
            {
                let _ = rx.recv();
            }
            let _ = handle.join();
        }
    }
}

impl Drop for ControllerInner {
    fn drop(&mut self) {
        self.shutdown_worker();
    }
}

#[derive(Clone)]
pub struct PlaybackSessionController {
    inner: Arc<ControllerInner>,
}

impl PlaybackSessionController {
    pub fn new(sink: Box<dyn AudioOutputSink>) -> Result<Self, SessionError> {
        let ncm_server = Arc::new(NcmLoopbackServer::new()?);
        Self::with_ncm_server(sink, ncm_server)
    }

    pub fn new_platform_default() -> Result<Self, SessionError> {
        Self::new(Box::new(new_platform_dual_mode_output()))
    }

    pub fn with_ncm_server(
        mut sink: Box<dyn AudioOutputSink>,
        ncm_server: Arc<NcmLoopbackServer>,
    ) -> Result<Self, SessionError> {
        let initial_signal_path = synthesize_signal_path(sink.refresh_signal_path(), None, None);
        let shared = Arc::new(SharedSessionState::new(initial_signal_path.clone()));
        let (cmd_tx, cmd_rx) = mpsc::channel();

        let worker_shared = Arc::clone(&shared);
        let worker_ncm = Arc::clone(&ncm_server);
        let dsp = DspProcessor::new(DspConfig::default());
        let spectrum = dsp.spectrum_handle();

        let handle = thread::Builder::new()
            .name("bitaria-session-transport".to_string())
            .spawn(move || {
                let engine = SessionEngine::new(
                    sink,
                    worker_ncm,
                    worker_shared,
                    cmd_rx,
                    initial_signal_path,
                    dsp,
                );
                engine.run();
            })?;

        Ok(Self {
            inner: Arc::new(ControllerInner {
                cmd_tx,
                shared,
                spectrum,
                ncm_server,
                worker: Mutex::new(Some(handle)),
            }),
        })
    }

    pub fn load_and_play(
        &self,
        item: PlayableItem,
        source: SessionMediaSource,
        start_offset_ms: Option<u64>,
    ) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::LoadAndPlay {
            item,
            source,
            start_offset_ms,
            reply,
        })
    }

    pub fn pause(&self) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::Pause { reply })
    }

    pub fn resume(&self) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::Resume { reply })
    }

    pub fn seek(&self, target_ms: u64) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::Seek { target_ms, reply })
    }

    pub fn stop(&self) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::Stop { reply })
    }

    pub fn preload_next(
        &self,
        item: PlayableItem,
        source: SessionMediaSource,
    ) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::PreloadNext {
            item,
            source,
            reply,
        })
    }

    pub fn clear_preloaded_next(&self) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::ClearPreload { reply })
    }

    pub fn set_queue_context(
        &self,
        queue_index: Option<usize>,
        queue_len: usize,
    ) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::SetQueueContext {
            queue_index,
            queue_len,
            reply,
        })
    }

    pub fn set_dsp_config(&self, config: DspConfig) -> Result<(), SessionError> {
        self.send_sync_command(|reply| EngineCommand::UpdateDspConfig { config, reply })
    }

    pub fn spectrum_snapshot(&self) -> AudioSpectrumFrame {
        if !matches!(self.snapshot().phase, PlaybackPhase::Playing) {
            return AudioSpectrumFrame::default();
        }
        match self.inner.spectrum.lock() {
            Ok(guard) => guard.clone(),
            Err(poisoned) => poisoned.into_inner().clone(),
        }
    }

    pub fn snapshot(&self) -> PlaybackProgressSnapshot {
        self.inner.shared.read_snapshot()
    }

    pub fn subscribe(&self) -> Receiver<SessionEvent> {
        self.inner.shared.subscribe()
    }

    pub fn ncm_loopback_addr(&self) -> SocketAddr {
        self.inner.ncm_server.local_addr()
    }

    pub fn shutdown(&self) {
        self.inner.shutdown_worker();
    }

    fn send_sync_command(
        &self,
        build: impl FnOnce(mpsc::SyncSender<Result<(), SessionError>>) -> EngineCommand,
    ) -> Result<(), SessionError> {
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        self.inner
            .cmd_tx
            .send(build(reply_tx))
            .map_err(|_| SessionError::WorkerShutDown)?;
        reply_rx.recv().map_err(|_| SessionError::WorkerShutDown)?
    }
}
