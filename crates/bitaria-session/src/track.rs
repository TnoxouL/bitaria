use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::JoinHandle;
use std::time::Instant;

use bitaria_decoder::{DecoderError, FfmpegDecodeSession};
use bitaria_ncm::NcmLoopbackServer;
use bitaria_protocol::{
    AuthoritativeStreamFormat, PlayableItem, SignalPathSnapshot, SourceOriginTag,
};

use crate::error::SessionError;
use crate::source::{PreparedMediaSource, SessionMediaSource};

pub(crate) const PRELOAD_BUFFER_SECONDS: usize = 2;
pub(crate) const PUMP_CHUNK_FRAMES: usize = 1_024;
pub(crate) const PUMP_CHUNK_SAMPLES: usize = PUMP_CHUNK_FRAMES * 2;

pub(crate) struct PreloadedTrack {
    pub(crate) item: PlayableItem,
    pub(crate) prepared_source: PreparedMediaSource,
    pub(crate) decoder: FfmpegDecodeSession,
    pub(crate) format: AuthoritativeStreamFormat,
    pub(crate) initial_pcm: Vec<i32>,
    pub(crate) hit_eof_during_preload: bool,
    pub(crate) deferred_error: Option<DecoderError>,
}

pub(crate) enum NextTrackSlot {
    Empty,
    Staged {
        item: PlayableItem,
        source: SessionMediaSource,
    },
    Preloading {
        item: PlayableItem,
        cancel: Arc<AtomicBool>,
        handle: JoinHandle<Result<PreloadedTrack, SessionError>>,
    },
    Ready(Box<PreloadedTrack>),
    Failed {
        item: PlayableItem,
        error: SessionError,
    },
}

pub(crate) struct ManagedNextSlot {
    slot: NextTrackSlot,
}

impl Default for ManagedNextSlot {
    fn default() -> Self {
        Self {
            slot: NextTrackSlot::Empty,
        }
    }
}

impl ManagedNextSlot {
    pub(crate) fn as_ref(&self) -> &NextTrackSlot {
        &self.slot
    }

    pub(crate) fn set(&mut self, next: NextTrackSlot) {
        self.clear();
        self.slot = next;
    }

    pub(crate) fn take(&mut self) -> NextTrackSlot {
        std::mem::replace(&mut self.slot, NextTrackSlot::Empty)
    }

    pub(crate) fn clear(&mut self) {
        let previous = self.take();
        match previous {
            NextTrackSlot::Empty | NextTrackSlot::Staged { .. } | NextTrackSlot::Failed { .. } => {}
            NextTrackSlot::Preloading { cancel, handle, .. } => {
                cancel.store(true, Ordering::Release);
                if let Ok(Ok(mut preloaded)) = handle.join() {
                    drop(preloaded.decoder);
                    preloaded.prepared_source.revoke_lease();
                }
            }
            NextTrackSlot::Ready(mut preloaded) => {
                drop(preloaded.decoder);
                preloaded.prepared_source.revoke_lease();
            }
        }
    }
}

impl Drop for ManagedNextSlot {
    fn drop(&mut self) {
        self.clear();
    }
}

pub(crate) struct ActiveTrackState {
    pub(crate) item: PlayableItem,
    pub(crate) prepared_source: PreparedMediaSource,
    pub(crate) decoder: Option<FfmpegDecodeSession>,
    pub(crate) format: AuthoritativeStreamFormat,
    pub(crate) duration_ms: Option<u64>,
    pub(crate) base_offset_ms: u64,
    pub(crate) total_written_samples: u64,
    pub(crate) pending_pcm: Vec<i32>,
    pub(crate) pending_pcm_offset: usize,
    pub(crate) staged_write_buf: Vec<i32>,
    pub(crate) staged_write_pos: usize,
    pub(crate) decoder_eof: bool,
    pub(crate) deferred_decoder_error: Option<DecoderError>,
    pub(crate) preload_window_notified: bool,
    pub(crate) zero_write_since: Option<Instant>,
}

impl ActiveTrackState {
    pub(crate) fn new_direct(
        item: PlayableItem,
        prepared_source: PreparedMediaSource,
        decoder: FfmpegDecodeSession,
        format: AuthoritativeStreamFormat,
        base_offset_ms: u64,
    ) -> Self {
        let duration_ms = resolve_track_duration(&format, &prepared_source, &item);
        Self {
            item,
            prepared_source,
            decoder: Some(decoder),
            format,
            duration_ms,
            base_offset_ms,
            total_written_samples: 0,
            pending_pcm: Vec::new(),
            pending_pcm_offset: 0,
            staged_write_buf: Vec::with_capacity(PUMP_CHUNK_SAMPLES),
            staged_write_pos: 0,
            decoder_eof: false,
            deferred_decoder_error: None,
            preload_window_notified: false,
            zero_write_since: None,
        }
    }

    pub(crate) fn from_preloaded(preloaded: PreloadedTrack) -> Self {
        let duration_ms = resolve_track_duration(
            &preloaded.format,
            &preloaded.prepared_source,
            &preloaded.item,
        );
        Self {
            item: preloaded.item,
            prepared_source: preloaded.prepared_source,
            decoder: Some(preloaded.decoder),
            format: preloaded.format,
            duration_ms,
            base_offset_ms: 0,
            total_written_samples: 0,
            pending_pcm: preloaded.initial_pcm,
            pending_pcm_offset: 0,
            staged_write_buf: Vec::with_capacity(PUMP_CHUNK_SAMPLES),
            staged_write_pos: 0,
            decoder_eof: preloaded.hit_eof_during_preload,
            deferred_decoder_error: preloaded.deferred_error,
            preload_window_notified: false,
            zero_write_since: None,
        }
    }

    pub(crate) fn written_frames(&self) -> u64 {
        self.total_written_samples / 2
    }

    pub(crate) fn position_ms(&self) -> u64 {
        compute_position_ms(
            self.base_offset_ms,
            self.written_frames(),
            self.format.sample_rate_hz,
        )
    }

    pub(crate) fn terminate_decoder_keep_lease(&mut self) {
        self.decoder.take();
        self.pending_pcm.clear();
        self.pending_pcm_offset = 0;
        self.staged_write_buf.clear();
        self.staged_write_pos = 0;
        self.deferred_decoder_error = None;
        self.zero_write_since = None;
    }

    pub(crate) fn reset_after_seek(&mut self, decoder: FfmpegDecodeSession, target_ms: u64) {
        let latest_fmt = decoder.format().clone();
        if self.duration_ms.is_none() {
            self.duration_ms =
                resolve_track_duration(&latest_fmt, &self.prepared_source, &self.item);
        }
        self.format = latest_fmt;
        self.decoder = Some(decoder);
        self.base_offset_ms = target_ms;
        self.total_written_samples = 0;
        self.pending_pcm.clear();
        self.pending_pcm_offset = 0;
        self.staged_write_buf.clear();
        self.staged_write_pos = 0;
        self.decoder_eof = false;
        self.deferred_decoder_error = None;
        self.preload_window_notified = false;
        self.zero_write_since = None;
    }

    pub(crate) fn shutdown(&mut self) {
        self.terminate_decoder_keep_lease();
        self.prepared_source.revoke_lease();
    }
}

impl Drop for ActiveTrackState {
    fn drop(&mut self) {
        self.shutdown();
    }
}

pub(crate) fn run_preload_job(
    item: PlayableItem,
    source: SessionMediaSource,
    ncm_server: Arc<NcmLoopbackServer>,
    cancel: Arc<AtomicBool>,
) -> Result<PreloadedTrack, SessionError> {
    if cancel.load(Ordering::Acquire) {
        return Err(SessionError::WorkerShutDown);
    }

    let mut prepared_source = PreparedMediaSource::prepare(source, &ncm_server)?;
    if cancel.load(Ordering::Acquire) {
        prepared_source.revoke_lease();
        return Err(SessionError::WorkerShutDown);
    }

    let decode_cfg = prepared_source.build_decode_config(None);
    let mut decoder = match FfmpegDecodeSession::spawn(decode_cfg) {
        Ok(dec) => dec,
        Err(err) => {
            prepared_source.revoke_lease();
            return Err(SessionError::Decoder(err));
        }
    };

    let format = decoder.format().clone();
    let max_frames = usize::try_from(format.sample_rate_hz)
        .unwrap_or(48_000)
        .saturating_mul(PRELOAD_BUFFER_SECONDS);
    let max_samples = max_frames.saturating_mul(2);

    let mut initial_pcm = Vec::with_capacity(max_samples.min(64 * 1024));
    let mut scratch = vec![0_i32; PUMP_CHUNK_SAMPLES];
    let mut hit_eof_during_preload = false;
    let mut deferred_error = None;

    while initial_pcm.len() < max_samples {
        if cancel.load(Ordering::Acquire) {
            drop(decoder);
            prepared_source.revoke_lease();
            return Err(SessionError::WorkerShutDown);
        }
        let remaining = max_samples - initial_pcm.len();
        let want = remaining.min(scratch.len()) & !1;
        if want == 0 {
            break;
        }
        match decoder.read_samples(&mut scratch[..want]) {
            Ok(0) => {
                hit_eof_during_preload = true;
                break;
            }
            Ok(n) => {
                initial_pcm.extend_from_slice(&scratch[..n]);
            }
            Err(err) => {
                if initial_pcm.is_empty() {
                    drop(decoder);
                    prepared_source.revoke_lease();
                    return Err(SessionError::Decoder(err));
                }
                deferred_error = Some(err);
                break;
            }
        }
    }

    Ok(PreloadedTrack {
        item,
        prepared_source,
        decoder,
        format,
        initial_pcm,
        hit_eof_during_preload,
        deferred_error,
    })
}

pub(crate) fn compute_position_ms(
    base_offset_ms: u64,
    written_frames: u64,
    sample_rate_hz: u32,
) -> u64 {
    if sample_rate_hz == 0 {
        return base_offset_ms;
    }
    let elapsed_ms = (u128::from(written_frames) * 1_000) / u128::from(sample_rate_hz);
    base_offset_ms.saturating_add(u64::try_from(elapsed_ms).unwrap_or(u64::MAX))
}

pub(crate) fn item_declared_duration(item: &PlayableItem) -> Option<u64> {
    match item {
        PlayableItem::LocalFile { .. } => None,
        PlayableItem::ProviderTrack { track } => track.duration_ms,
    }
}

pub(crate) fn resolve_track_duration(
    format: &AuthoritativeStreamFormat,
    prepared: &PreparedMediaSource,
    item: &PlayableItem,
) -> Option<u64> {
    format
        .duration_ms
        .or_else(|| prepared.ncm_duration_ms())
        .or_else(|| item_declared_duration(item))
}

pub(crate) fn synthesize_signal_path(
    mut raw: SignalPathSnapshot,
    source: Option<&SessionMediaSource>,
    format: Option<&AuthoritativeStreamFormat>,
) -> SignalPathSnapshot {
    match source {
        Some(src) => {
            raw.requested_quality = src.requested_quality;
            raw.source_origin = src.origin_tag;
        }
        None => {
            raw.requested_quality = None;
            raw.source_origin = SourceOriginTag::OfficialOriginal;
        }
    }
    match format {
        Some(fmt) => {
            if raw.authoritative_format.is_none() {
                raw.authoritative_format = Some(fmt.clone());
            }
        }
        None => {
            raw.authoritative_format = None;
        }
    }
    raw
}
