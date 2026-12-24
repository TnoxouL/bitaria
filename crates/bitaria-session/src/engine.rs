use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{Receiver, RecvError, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use bitaria_decoder::FfmpegDecodeSession;
use bitaria_dsp::DspProcessor;
use bitaria_ncm::NcmLoopbackServer;
use bitaria_output::{AudioOutputSink, OutputError};
use bitaria_protocol::{
    DspConfig, PlayableItem, PlaybackPhase, PlaybackProgressSnapshot, SignalPathSnapshot,
};

use crate::error::SessionError;
use crate::event::{EngineCommand, SessionEvent, SharedSessionState};
use crate::source::{PreparedMediaSource, SessionMediaSource};
use crate::track::{
    ActiveTrackState, ManagedNextSlot, NextTrackSlot, PUMP_CHUNK_SAMPLES, PreloadedTrack,
    item_declared_duration, run_preload_job, synthesize_signal_path,
};

pub const PROGRESS_BROADCAST_INTERVAL: Duration = Duration::from_millis(200);
pub const PRELOAD_WINDOW_MS: u64 = 15_000;

const OUTPUT_STALL_TIMEOUT: Duration = Duration::from_secs(3);
const OUTPUT_FULL_RETRY_WAIT: Duration = Duration::from_millis(2);

pub(crate) struct SessionEngine {
    sink: Box<dyn AudioOutputSink>,
    ncm_server: Arc<NcmLoopbackServer>,
    shared: Arc<SharedSessionState>,
    cmd_rx: Receiver<EngineCommand>,
    peeked_cmd: Option<EngineCommand>,
    phase: PlaybackPhase,
    current_item: Option<PlayableItem>,
    position_ms: u64,
    duration_ms: Option<u64>,
    queue_index: Option<usize>,
    queue_len: usize,
    signal_path: SignalPathSnapshot,
    active: Option<ActiveTrackState>,
    next_slot: ManagedNextSlot,
    decode_scratch: Vec<i32>,
    dsp: DspProcessor,
    last_progress_tick: Instant,
    has_configured_sink: bool,
    running: bool,
}

impl SessionEngine {
    pub(crate) fn new(
        sink: Box<dyn AudioOutputSink>,
        ncm_server: Arc<NcmLoopbackServer>,
        shared: Arc<SharedSessionState>,
        cmd_rx: Receiver<EngineCommand>,
        initial_signal_path: SignalPathSnapshot,
    ) -> Self {
        Self {
            sink,
            ncm_server,
            shared,
            cmd_rx,
            peeked_cmd: None,
            phase: PlaybackPhase::Idle,
            current_item: None,
            position_ms: 0,
            duration_ms: None,
            queue_index: None,
            queue_len: 0,
            signal_path: initial_signal_path,
            active: None,
            next_slot: ManagedNextSlot::default(),
            decode_scratch: vec![0_i32; PUMP_CHUNK_SAMPLES],
            dsp: DspProcessor::new(DspConfig::default()),
            last_progress_tick: Instant::now(),
            has_configured_sink: false,
            running: true,
        }
    }

    pub(crate) fn run(mut self) {
        while self.running {
            self.drain_pending_commands();
            if !self.running {
                break;
            }

            if !matches!(self.phase, PlaybackPhase::Playing) {
                match self.blocking_next_command() {
                    Ok(cmd) => self.handle_command(cmd),
                    Err(_) => break,
                }
                continue;
            }

            self.harvest_finished_preload();
            self.pump_playing_step();
        }

        self.cleanup_all();
    }

    fn cleanup_all(&mut self) {
        if let Some(mut active) = self.active.take() {
            active.shutdown();
        }
        if self.has_configured_sink {
            let _ = self.sink.flush();
            let _ = self.sink.pause();
            self.has_configured_sink = false;
        }
        self.next_slot.clear();
    }

    fn has_pending_commands(&mut self) -> bool {
        if self.peeked_cmd.is_some() {
            return true;
        }
        match self.cmd_rx.try_recv() {
            Ok(cmd) => {
                self.peeked_cmd = Some(cmd);
                true
            }
            Err(_) => false,
        }
    }

    fn try_next_command(&mut self) -> Option<EngineCommand> {
        if let Some(cmd) = self.peeked_cmd.take() {
            return Some(cmd);
        }
        self.cmd_rx.try_recv().ok()
    }

    fn blocking_next_command(&mut self) -> Result<EngineCommand, RecvError> {
        if let Some(cmd) = self.peeked_cmd.take() {
            return Ok(cmd);
        }
        self.cmd_rx.recv()
    }

    fn timeout_next_command(
        &mut self,
        timeout: Duration,
    ) -> Result<EngineCommand, RecvTimeoutError> {
        if let Some(cmd) = self.peeked_cmd.take() {
            return Ok(cmd);
        }
        self.cmd_rx.recv_timeout(timeout)
    }

    fn drain_pending_commands(&mut self) {
        while self.running {
            let Some(cmd) = self.try_next_command() else {
                break;
            };
            self.handle_command(cmd);
        }
    }

    fn handle_command(&mut self, cmd: EngineCommand) {
        match cmd {
            EngineCommand::LoadAndPlay {
                item,
                source,
                start_offset_ms,
                reply,
            } => {
                let res = self.cmd_load_and_play(item, source, start_offset_ms);
                let _ = reply.send(res);
            }
            EngineCommand::Pause { reply } => {
                let res = self.cmd_pause();
                let _ = reply.send(res);
            }
            EngineCommand::Resume { reply } => {
                let res = self.cmd_resume();
                let _ = reply.send(res);
            }
            EngineCommand::Seek { target_ms, reply } => {
                let res = self.cmd_seek(target_ms);
                let _ = reply.send(res);
            }
            EngineCommand::Stop { reply } => {
                let res = self.cmd_stop();
                let _ = reply.send(res);
            }
            EngineCommand::PreloadNext {
                item,
                source,
                reply,
            } => {
                let res = self.cmd_preload_next(item, source);
                let _ = reply.send(res);
            }
            EngineCommand::ClearPreload { reply } => {
                self.next_slot.clear();
                let _ = reply.send(Ok(()));
            }
            EngineCommand::SetQueueContext {
                queue_index,
                queue_len,
                reply,
            } => {
                self.queue_index = queue_index;
                self.queue_len = queue_len;
                self.publish_progress(false);
                let _ = reply.send(Ok(()));
            }
            EngineCommand::UpdateDspConfig { config, reply } => {
                self.dsp.update_config(config);
                self.signal_path.dsp = self.dsp.signal_summary();
                self.publish_progress(false);
                let _ = reply.send(Ok(()));
            }
            EngineCommand::Shutdown { reply } => {
                self.running = false;
                self.cleanup_all();
                if let Some(tx) = reply {
                    let _ = tx.send(());
                }
            }
        }
    }

    fn cmd_load_and_play(
        &mut self,
        item: PlayableItem,
        source: SessionMediaSource,
        start_offset_ms: Option<u64>,
    ) -> Result<(), SessionError> {
        if let Some(mut old_active) = self.active.take() {
            old_active.shutdown();
        }
        self.next_slot.clear();

        let start_ms = start_offset_ms.unwrap_or(0);
        self.phase = PlaybackPhase::Loading;
        self.current_item = Some(item.clone());
        self.position_ms = start_ms;
        self.duration_ms = item_declared_duration(&item);
        self.signal_path =
            synthesize_signal_path(self.sink.refresh_signal_path(), Some(&source), None);
        self.publish_progress(false);

        let mut prepared = match PreparedMediaSource::prepare(source, &self.ncm_server) {
            Ok(p) => p,
            Err(err) => {
                self.enter_failed_state(&err, start_ms);
                return Err(err);
            }
        };

        let decode_cfg = prepared.build_decode_config(start_offset_ms);
        let decoder = match FfmpegDecodeSession::spawn(decode_cfg) {
            Ok(session) => session,
            Err(dec_err) => {
                prepared.revoke_lease();
                let err = SessionError::Decoder(dec_err);
                self.enter_failed_state(&err, start_ms);
                return Err(err);
            }
        };

        let format = decoder.format().clone();
        let raw_sp = match self.sink.configure_stream(&format) {
            Ok(sp) => sp,
            Err(out_err) => {
                drop(decoder);
                prepared.revoke_lease();
                let err = SessionError::Output(out_err);
                self.enter_failed_state(&err, start_ms);
                return Err(err);
            }
        };
        self.has_configured_sink = true;
        self.dsp
            .set_track_replay_gain(prepared.source.replay_gain.clone());
        self.dsp.prepare(format.sample_rate_hz, format.valid_bits);
        self.dsp.reset_state();

        let mut signal_path = synthesize_signal_path(raw_sp, Some(&prepared.source), Some(&format));
        signal_path.dsp = self.dsp.signal_summary();
        let active =
            ActiveTrackState::new_direct(item.clone(), prepared, decoder, format.clone(), start_ms);

        self.phase = PlaybackPhase::Playing;
        self.current_item = Some(item.clone());
        self.position_ms = start_ms;
        self.duration_ms = active.duration_ms;
        self.signal_path = signal_path.clone();
        self.active = Some(active);
        self.last_progress_tick = Instant::now();

        let snap = self.build_snapshot();
        self.shared.store_snapshot(snap.clone());
        self.shared.publish_event(SessionEvent::TrackTransitioned {
            item,
            format,
            signal_path,
        });
        self.shared.publish_event(SessionEvent::Progress(snap));

        self.check_preload_window_and_trigger();
        Ok(())
    }

    fn cmd_pause(&mut self) -> Result<(), SessionError> {
        if self.active.is_none() {
            return Err(SessionError::NoActiveTrack);
        }
        if matches!(self.phase, PlaybackPhase::Paused) {
            return Ok(());
        }
        if let Some(ref active) = self.active {
            self.position_ms = active.position_ms();
        }
        let raw_sp = self.sink.pause()?;
        if let Some(ref mut active) = self.active {
            active.zero_write_since = None;
            self.signal_path = synthesize_signal_path(
                raw_sp,
                Some(&active.prepared_source.source),
                Some(&active.format),
            );
        }
        self.phase = PlaybackPhase::Paused;
        self.publish_progress(false);
        Ok(())
    }

    fn cmd_resume(&mut self) -> Result<(), SessionError> {
        if self.active.is_none() {
            return Err(SessionError::NoActiveTrack);
        }
        if matches!(self.phase, PlaybackPhase::Playing) {
            return Ok(());
        }
        let raw_sp = self.sink.resume()?;
        if let Some(ref mut active) = self.active {
            active.zero_write_since = None;
            self.position_ms = active.position_ms();
            self.signal_path = synthesize_signal_path(
                raw_sp,
                Some(&active.prepared_source.source),
                Some(&active.format),
            );
        }
        self.phase = PlaybackPhase::Playing;
        self.last_progress_tick = Instant::now();
        self.publish_progress(false);
        Ok(())
    }

    fn cmd_seek(&mut self, target_ms: u64) -> Result<(), SessionError> {
        if self.active.is_none() {
            return Err(SessionError::NoActiveTrack);
        }
        let was_paused = matches!(self.phase, PlaybackPhase::Paused);

        if let Some(ref mut active) = self.active {
            active.terminate_decoder_keep_lease();
        }

        let mut latest_raw_sp = match self.sink.flush() {
            Ok(sp) => sp,
            Err(out_err) => {
                let err = SessionError::Output(out_err);
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.next_slot.clear();
                self.enter_failed_state(&err, target_ms);
                return Err(err);
            }
        };

        let decode_cfg = self
            .active
            .as_ref()
            .expect("active track checked above")
            .prepared_source
            .build_decode_config(Some(target_ms));

        let new_decoder = match FfmpegDecodeSession::spawn(decode_cfg) {
            Ok(dec) => dec,
            Err(dec_err) => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.next_slot.clear();
                let err = SessionError::Decoder(dec_err);
                self.enter_failed_state(&err, target_ms);
                return Err(err);
            }
        };

        if was_paused {
            latest_raw_sp = match self.sink.pause() {
                Ok(sp) => sp,
                Err(out_err) => {
                    drop(new_decoder);
                    if let Some(mut old_active) = self.active.take() {
                        old_active.shutdown();
                    }
                    self.next_slot.clear();
                    let err = SessionError::Output(out_err);
                    self.enter_failed_state(&err, target_ms);
                    return Err(err);
                }
            };
        }

        if let Some(ref mut active) = self.active {
            active.reset_after_seek(new_decoder, target_ms);
            self.dsp
                .prepare(active.format.sample_rate_hz, active.format.valid_bits);
            self.dsp.reset_state();
            self.duration_ms = active.duration_ms;
            self.signal_path = synthesize_signal_path(
                latest_raw_sp,
                Some(&active.prepared_source.source),
                Some(&active.format),
            );
            self.signal_path.dsp = self.dsp.signal_summary();
        }

        self.position_ms = target_ms;
        self.phase = if was_paused {
            PlaybackPhase::Paused
        } else {
            self.last_progress_tick = Instant::now();
            PlaybackPhase::Playing
        };

        self.publish_progress(false);
        self.check_preload_window_and_trigger();
        Ok(())
    }

    fn cmd_stop(&mut self) -> Result<(), SessionError> {
        if let Some(mut old_active) = self.active.take() {
            old_active.shutdown();
        }

        let mut sink_err: Option<OutputError> = None;
        if self.has_configured_sink {
            match self.sink.flush() {
                Ok(_) | Err(OutputError::StreamNotConfigured) => {}
                Err(err) => sink_err = Some(err),
            }
            match self.sink.pause() {
                Ok(sp) => {
                    self.signal_path = synthesize_signal_path(sp, None, None);
                }
                Err(OutputError::StreamNotConfigured) => {
                    self.signal_path =
                        synthesize_signal_path(self.sink.refresh_signal_path(), None, None);
                }
                Err(err) => {
                    if sink_err.is_none() {
                        sink_err = Some(err);
                    }
                    self.signal_path =
                        synthesize_signal_path(self.sink.refresh_signal_path(), None, None);
                }
            }
        } else {
            self.signal_path = synthesize_signal_path(self.sink.refresh_signal_path(), None, None);
        }

        self.next_slot.clear();
        self.phase = PlaybackPhase::Stopped;
        self.current_item = None;
        self.position_ms = 0;
        self.duration_ms = None;
        self.publish_progress(false);

        match sink_err {
            Some(err) => Err(SessionError::Output(err)),
            None => Ok(()),
        }
    }

    fn cmd_preload_next(
        &mut self,
        item: PlayableItem,
        source: SessionMediaSource,
    ) -> Result<(), SessionError> {
        self.next_slot.set(NextTrackSlot::Staged { item, source });
        self.check_preload_window_and_trigger();
        Ok(())
    }

    fn check_preload_window_and_trigger(&mut self) {
        let window_info = self.active.as_mut().and_then(|active| {
            let duration_ms = active.duration_ms?;
            let current_pos = active.position_ms();
            let remaining_ms = duration_ms.saturating_sub(current_pos);
            if remaining_ms <= PRELOAD_WINDOW_MS {
                let should_notify = !active.preload_window_notified;
                active.preload_window_notified = true;
                Some((remaining_ms, should_notify))
            } else {
                None
            }
        });

        if let Some((remaining_ms, should_notify)) = window_info {
            if should_notify {
                self.shared
                    .publish_event(SessionEvent::PreloadWindowReached { remaining_ms });
            }
            self.start_staged_preload_if_needed();
        }
    }

    fn start_staged_preload_if_needed(&mut self) {
        if !matches!(self.next_slot.as_ref(), NextTrackSlot::Staged { .. }) {
            return;
        }
        let NextTrackSlot::Staged { item, source } = self.next_slot.take() else {
            return;
        };

        let cancel = Arc::new(AtomicBool::new(false));
        let worker_cancel = Arc::clone(&cancel);
        let worker_ncm = Arc::clone(&self.ncm_server);
        let worker_item = item.clone();

        match thread::Builder::new()
            .name("bitaria-session-preload".to_string())
            .spawn(move || run_preload_job(worker_item, source, worker_ncm, worker_cancel))
        {
            Ok(handle) => {
                self.next_slot.set(NextTrackSlot::Preloading {
                    item,
                    cancel,
                    handle,
                });
            }
            Err(io_err) => {
                self.next_slot.set(NextTrackSlot::Failed {
                    item,
                    error: SessionError::WorkerSpawn(io_err),
                });
            }
        }
    }

    fn harvest_finished_preload(&mut self) {
        let is_done = match self.next_slot.as_ref() {
            NextTrackSlot::Preloading { handle, .. } => handle.is_finished(),
            _ => false,
        };
        if !is_done {
            return;
        }
        let NextTrackSlot::Preloading { item, handle, .. } = self.next_slot.take() else {
            return;
        };

        match handle.join() {
            Ok(Ok(preloaded)) => {
                self.next_slot
                    .set(NextTrackSlot::Ready(Box::new(preloaded)));
            }
            Ok(Err(error)) => {
                self.next_slot.set(NextTrackSlot::Failed { item, error });
            }
            Err(_) => {
                self.next_slot.set(NextTrackSlot::Failed {
                    item,
                    error: SessionError::WorkerShutDown,
                });
            }
        }
    }

    fn pump_playing_step(&mut self) {
        enum StepOutcome {
            ReadyToWrite,
            WroteSamples(u64),
            SinkBufferFull,
            TrackReachedEof,
            StreamError { err: SessionError, pos_ms: u64 },
        }

        let outcome = {
            let Some(ref mut active) = self.active else {
                return;
            };

            let fill_outcome = if active.staged_write_pos >= active.staged_write_buf.len() {
                active.staged_write_buf.clear();
                active.staged_write_pos = 0;

                if active.pending_pcm_offset < active.pending_pcm.len() {
                    let available = active.pending_pcm.len() - active.pending_pcm_offset;
                    let take = available.min(PUMP_CHUNK_SAMPLES);
                    let end = active.pending_pcm_offset + take;
                    active
                        .staged_write_buf
                        .extend_from_slice(&active.pending_pcm[active.pending_pcm_offset..end]);
                    self.dsp
                        .process_interleaved_i32(&mut active.staged_write_buf);
                    active.pending_pcm_offset = end;
                    if active.pending_pcm_offset >= active.pending_pcm.len() {
                        active.pending_pcm = Vec::new();
                        active.pending_pcm_offset = 0;
                    }
                    StepOutcome::ReadyToWrite
                } else if let Some(deferred_err) = active.deferred_decoder_error.take() {
                    StepOutcome::StreamError {
                        err: SessionError::Decoder(deferred_err),
                        pos_ms: active.position_ms(),
                    }
                } else if active.decoder_eof {
                    StepOutcome::TrackReachedEof
                } else if let Some(ref mut decoder) = active.decoder {
                    match decoder.read_samples(&mut self.decode_scratch[..PUMP_CHUNK_SAMPLES]) {
                        Ok(0) => {
                            active.decoder_eof = true;
                            StepOutcome::TrackReachedEof
                        }
                        Ok(read_count) => {
                            active
                                .staged_write_buf
                                .extend_from_slice(&self.decode_scratch[..read_count]);
                            self.dsp
                                .process_interleaved_i32(&mut active.staged_write_buf);
                            StepOutcome::ReadyToWrite
                        }
                        Err(dec_err) => StepOutcome::StreamError {
                            err: SessionError::Decoder(dec_err),
                            pos_ms: active.position_ms(),
                        },
                    }
                } else {
                    StepOutcome::TrackReachedEof
                }
            } else {
                StepOutcome::ReadyToWrite
            };

            match fill_outcome {
                StepOutcome::ReadyToWrite => {
                    let slice = &active.staged_write_buf[active.staged_write_pos..];
                    if slice.is_empty() {
                        StepOutcome::WroteSamples(active.position_ms())
                    } else {
                        match self.sink.write_samples(slice) {
                            Ok(0) => {
                                let now = Instant::now();
                                let stall_start = *active.zero_write_since.get_or_insert(now);
                                if now.duration_since(stall_start) >= OUTPUT_STALL_TIMEOUT {
                                    StepOutcome::StreamError {
                                        err: SessionError::Output(OutputError::BufferFullTimeout),
                                        pos_ms: active.position_ms(),
                                    }
                                } else {
                                    StepOutcome::SinkBufferFull
                                }
                            }
                            Ok(written) => {
                                active.zero_write_since = None;
                                active.staged_write_pos += written;
                                active.total_written_samples =
                                    active.total_written_samples.saturating_add(written as u64);
                                StepOutcome::WroteSamples(active.position_ms())
                            }
                            Err(out_err) => StepOutcome::StreamError {
                                err: SessionError::Output(out_err),
                                pos_ms: active.position_ms(),
                            },
                        }
                    }
                }
                other => other,
            }
        };

        match outcome {
            StepOutcome::ReadyToWrite => {}
            StepOutcome::WroteSamples(pos_ms) => {
                self.position_ms = pos_ms;
                self.shared.store_live_position(pos_ms);
                self.check_preload_window_and_trigger();
                if self.last_progress_tick.elapsed() >= PROGRESS_BROADCAST_INTERVAL {
                    self.publish_progress(true);
                    self.last_progress_tick = Instant::now();
                }
            }
            StepOutcome::SinkBufferFull => {
                if self.last_progress_tick.elapsed() >= PROGRESS_BROADCAST_INTERVAL {
                    self.publish_progress(true);
                    self.last_progress_tick = Instant::now();
                }
                match self.timeout_next_command(OUTPUT_FULL_RETRY_WAIT) {
                    Ok(cmd) => self.handle_command(cmd),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => self.running = false,
                }
            }
            StepOutcome::TrackReachedEof => {
                self.handle_active_track_eof();
            }
            StepOutcome::StreamError { err, pos_ms } => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.next_slot.clear();
                self.enter_failed_state(&err, pos_ms);
            }
        }
    }

    fn handle_active_track_eof(&mut self) {
        let next = self.next_slot.take();
        match next {
            NextTrackSlot::Empty => {
                let final_pos = self
                    .active
                    .as_ref()
                    .map_or(self.position_ms, ActiveTrackState::position_ms);
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.position_ms = final_pos;
                self.phase = PlaybackPhase::Stopped;
                self.signal_path =
                    synthesize_signal_path(self.sink.refresh_signal_path(), None, None);
                let snap = self.build_snapshot();
                self.shared.store_snapshot(snap.clone());
                self.shared.publish_event(SessionEvent::TrackEnded);
                self.shared.publish_event(SessionEvent::Progress(snap));
            }
            NextTrackSlot::Ready(preloaded) => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.activate_preloaded_track(*preloaded);
            }
            NextTrackSlot::Preloading { item, handle, .. } => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                match handle.join() {
                    Ok(Ok(preloaded)) => self.activate_preloaded_track(preloaded),
                    Ok(Err(err)) => {
                        self.current_item = Some(item);
                        self.duration_ms =
                            self.current_item.as_ref().and_then(item_declared_duration);
                        self.enter_failed_state(&err, 0);
                    }
                    Err(_) => {
                        self.current_item = Some(item);
                        self.duration_ms =
                            self.current_item.as_ref().and_then(item_declared_duration);
                        self.enter_failed_state(&SessionError::WorkerShutDown, 0);
                    }
                }
            }
            NextTrackSlot::Staged { item, source } => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                let cancel = Arc::new(AtomicBool::new(false));
                match run_preload_job(item.clone(), source, Arc::clone(&self.ncm_server), cancel) {
                    Ok(preloaded) => self.activate_preloaded_track(preloaded),
                    Err(err) => {
                        self.current_item = Some(item);
                        self.duration_ms =
                            self.current_item.as_ref().and_then(item_declared_duration);
                        self.enter_failed_state(&err, 0);
                    }
                }
            }
            NextTrackSlot::Failed { item, error } => {
                if let Some(mut old_active) = self.active.take() {
                    old_active.shutdown();
                }
                self.current_item = Some(item);
                self.duration_ms = self.current_item.as_ref().and_then(item_declared_duration);
                self.enter_failed_state(&error, 0);
            }
        }
    }

    fn activate_preloaded_track(&mut self, mut preloaded: PreloadedTrack) {
        let format = preloaded.format.clone();
        let item = preloaded.item.clone();

        let raw_sp = match self.sink.configure_stream(&format) {
            Ok(sp) => sp,
            Err(out_err) => {
                drop(preloaded.decoder);
                preloaded.prepared_source.revoke_lease();
                self.current_item = Some(item);
                self.duration_ms = self.current_item.as_ref().and_then(item_declared_duration);
                let err = SessionError::Output(out_err);
                self.enter_failed_state(&err, 0);
                return;
            }
        };
        self.has_configured_sink = true;
        self.dsp
            .set_track_replay_gain(preloaded.prepared_source.source.replay_gain.clone());
        self.dsp.prepare(format.sample_rate_hz, format.valid_bits);
        self.dsp.reset_state();

        let mut signal_path = synthesize_signal_path(
            raw_sp,
            Some(&preloaded.prepared_source.source),
            Some(&format),
        );
        signal_path.dsp = self.dsp.signal_summary();
        let active = ActiveTrackState::from_preloaded(preloaded);

        self.phase = PlaybackPhase::Playing;
        self.current_item = Some(item.clone());
        self.position_ms = 0;
        self.duration_ms = active.duration_ms;
        self.signal_path = signal_path.clone();
        self.active = Some(active);
        self.last_progress_tick = Instant::now();

        let snap = self.build_snapshot();
        self.shared.store_snapshot(snap.clone());
        self.shared.publish_event(SessionEvent::TrackTransitioned {
            item,
            format,
            signal_path,
        });
        self.shared.publish_event(SessionEvent::Progress(snap));

        self.check_preload_window_and_trigger();
        self.flush_initial_preloaded_burst();
    }

    fn flush_initial_preloaded_burst(&mut self) {
        while matches!(self.phase, PlaybackPhase::Playing) && !self.has_pending_commands() {
            let has_preloaded_data = self.active.as_ref().is_some_and(|active| {
                active.pending_pcm_offset < active.pending_pcm.len()
                    || active.staged_write_pos < active.staged_write_buf.len()
            });
            if !has_preloaded_data {
                break;
            }

            let step_res = {
                let Some(ref mut active) = self.active else {
                    break;
                };
                if active.staged_write_pos >= active.staged_write_buf.len() {
                    active.staged_write_buf.clear();
                    active.staged_write_pos = 0;
                    let available = active.pending_pcm.len() - active.pending_pcm_offset;
                    let take = available.min(PUMP_CHUNK_SAMPLES);
                    if take == 0 {
                        break;
                    }
                    let end = active.pending_pcm_offset + take;
                    active
                        .staged_write_buf
                        .extend_from_slice(&active.pending_pcm[active.pending_pcm_offset..end]);
                    self.dsp
                        .process_interleaved_i32(&mut active.staged_write_buf);
                    active.pending_pcm_offset = end;
                    if active.pending_pcm_offset >= active.pending_pcm.len() {
                        active.pending_pcm = Vec::new();
                        active.pending_pcm_offset = 0;
                    }
                }
                let slice = &active.staged_write_buf[active.staged_write_pos..];
                match self.sink.write_samples(slice) {
                    Ok(0) => Ok(None),
                    Ok(written) => {
                        active.zero_write_since = None;
                        active.staged_write_pos += written;
                        active.total_written_samples =
                            active.total_written_samples.saturating_add(written as u64);
                        Ok(Some(active.position_ms()))
                    }
                    Err(out_err) => Err((SessionError::Output(out_err), active.position_ms())),
                }
            };

            match step_res {
                Ok(Some(pos_ms)) => {
                    self.position_ms = pos_ms;
                    self.shared.store_live_position(pos_ms);
                    self.check_preload_window_and_trigger();
                    if self.last_progress_tick.elapsed() >= PROGRESS_BROADCAST_INTERVAL {
                        self.publish_progress(true);
                        self.last_progress_tick = Instant::now();
                    }
                }
                Ok(None) => break,
                Err((err, pos_ms)) => {
                    if let Some(mut old_active) = self.active.take() {
                        old_active.shutdown();
                    }
                    self.next_slot.clear();
                    self.enter_failed_state(&err, pos_ms);
                    break;
                }
            }
        }
    }

    fn enter_failed_state(&mut self, err: &SessionError, position_ms: u64) {
        let message = err.to_string();
        let is_http_forbidden = err.is_http_forbidden();
        self.position_ms = position_ms;
        self.phase = PlaybackPhase::Failed {
            message: message.clone(),
        };
        self.signal_path = synthesize_signal_path(self.sink.refresh_signal_path(), None, None);

        let snap = self.build_snapshot();
        self.shared.store_snapshot(snap.clone());
        self.shared.publish_event(SessionEvent::StreamFailed {
            is_http_forbidden,
            position_ms,
            message,
        });
        self.shared.publish_event(SessionEvent::Progress(snap));
    }

    fn publish_progress(&mut self, refresh_sink_path: bool) {
        if refresh_sink_path {
            let raw_sp = self.sink.refresh_signal_path();
            self.signal_path = match self.active.as_ref() {
                Some(active) => synthesize_signal_path(
                    raw_sp,
                    Some(&active.prepared_source.source),
                    Some(&active.format),
                ),
                None => synthesize_signal_path(raw_sp, None, None),
            };
        }
        let snap = self.build_snapshot();
        self.shared.store_snapshot(snap.clone());
        self.shared.publish_event(SessionEvent::Progress(snap));
    }

    fn build_snapshot(&self) -> PlaybackProgressSnapshot {
        let buffered_ms = self.active.as_ref().and_then(|active| {
            active
                .prepared_source
                .buffered_ms(self.duration_ms, self.position_ms)
        });
        let mut signal_path = self.signal_path.clone();
        signal_path.dsp = self.dsp.signal_summary();
        PlaybackProgressSnapshot {
            phase: self.phase.clone(),
            current_item: self.current_item.clone(),
            position_ms: self.position_ms,
            duration_ms: self.duration_ms,
            buffered_ms,
            queue_index: self.queue_index,
            queue_len: self.queue_len,
            signal_path,
        }
    }
}
