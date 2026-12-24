use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use bitaria_decoder::DecodeSourceConfig;
use bitaria_ncm::{NcmLoopbackLease, NcmLoopbackServer, has_ncm_magic, is_ncm_path};
use bitaria_protocol::{AudioQualityTier, ReplayGainInfo, ResolvedAudioStream, SourceOriginTag};

use crate::error::SessionError;
use crate::stream_cache::{StreamCacheHandle, StreamCacheSpec};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionSourceKind {
    LocalPath(PathBuf),
    ResolvedStream(ResolvedAudioStream),
}

#[derive(Debug, Clone, PartialEq)]
pub struct SessionMediaSource {
    pub kind: SessionSourceKind,
    pub requested_quality: Option<AudioQualityTier>,
    pub origin_tag: SourceOriginTag,
    pub ffmpeg_bin: Option<PathBuf>,
    pub cache_spec: Option<StreamCacheSpec>,
    pub replay_gain: Option<ReplayGainInfo>,
}

impl SessionMediaSource {
    pub fn local_file(path: impl Into<PathBuf>) -> Self {
        Self {
            kind: SessionSourceKind::LocalPath(path.into()),
            requested_quality: None,
            origin_tag: SourceOriginTag::OfficialOriginal,
            ffmpeg_bin: None,
            cache_spec: None,
            replay_gain: None,
        }
    }

    pub fn from_path(path: impl AsRef<Path>) -> Self {
        Self::local_file(path.as_ref().to_path_buf())
    }

    pub fn remote_stream(
        stream: ResolvedAudioStream,
        requested_quality: Option<AudioQualityTier>,
    ) -> Self {
        let origin_tag = stream.origin_tag;
        Self {
            kind: SessionSourceKind::ResolvedStream(stream),
            requested_quality,
            origin_tag,
            ffmpeg_bin: None,
            cache_spec: None,
            replay_gain: None,
        }
    }

    pub fn from_resolved_stream(stream: ResolvedAudioStream) -> Self {
        Self::remote_stream(stream, None)
    }

    pub fn with_requested_quality(mut self, requested_quality: Option<AudioQualityTier>) -> Self {
        self.requested_quality = requested_quality;
        self
    }

    pub fn with_origin_tag(mut self, origin_tag: SourceOriginTag) -> Self {
        self.origin_tag = origin_tag;
        self
    }

    pub fn with_ffmpeg_bin(mut self, ffmpeg_bin: impl Into<PathBuf>) -> Self {
        self.ffmpeg_bin = Some(ffmpeg_bin.into());
        self
    }

    pub fn with_optional_ffmpeg_bin(mut self, ffmpeg_bin: Option<PathBuf>) -> Self {
        self.ffmpeg_bin = ffmpeg_bin;
        self
    }

    pub fn with_cache_spec(mut self, cache_spec: Option<StreamCacheSpec>) -> Self {
        self.cache_spec = cache_spec;
        self
    }

    pub fn with_replay_gain(mut self, replay_gain: Option<ReplayGainInfo>) -> Self {
        self.replay_gain = replay_gain;
        self
    }

    pub fn kind(&self) -> &SessionSourceKind {
        &self.kind
    }

    pub fn requested_quality(&self) -> Option<AudioQualityTier> {
        self.requested_quality
    }

    pub fn origin_tag(&self) -> SourceOriginTag {
        self.origin_tag
    }

    pub fn ffmpeg_bin(&self) -> Option<&Path> {
        self.ffmpeg_bin.as_deref()
    }
}

pub(crate) struct PreparedMediaSource {
    pub(crate) source: SessionMediaSource,
    ncm_lease: Option<NcmLoopbackLease>,
    stream_cache: Option<StreamCacheHandle>,
}

impl PreparedMediaSource {
    pub(crate) fn prepare(
        source: SessionMediaSource,
        ncm_server: &NcmLoopbackServer,
    ) -> Result<Self, SessionError> {
        let (ncm_lease, stream_cache) = match &source.kind {
            SessionSourceKind::LocalPath(path) => {
                if path.as_os_str().is_empty() {
                    return Err(SessionError::InvalidSource(
                        "local media path must not be empty".to_string(),
                    ));
                }
                let lease = if is_ncm_path(path) || file_starts_with_ncm_magic(path) {
                    Some(ncm_server.register_file(path)?)
                } else {
                    None
                };
                (lease, None)
            }
            SessionSourceKind::ResolvedStream(stream) => {
                if stream.url.trim().is_empty() {
                    return Err(SessionError::InvalidSource(
                        "resolved audio stream URL must not be empty".to_string(),
                    ));
                }
                let cache = source
                    .cache_spec
                    .as_ref()
                    .map(|spec| StreamCacheHandle::start_or_hit(stream, spec));
                (None, cache)
            }
        };

        Ok(Self {
            source,
            ncm_lease,
            stream_cache,
        })
    }

    pub(crate) fn build_decode_config(&self, seek_position_ms: Option<u64>) -> DecodeSourceConfig {
        let mut config = if let Some(ref lease) = self.ncm_lease {
            DecodeSourceConfig::new(lease.url())
        } else if let Some(local_cache) = self
            .stream_cache
            .as_ref()
            .and_then(StreamCacheHandle::cached_ready_path)
        {
            DecodeSourceConfig::from_path(local_cache)
        } else {
            match &self.source.kind {
                SessionSourceKind::LocalPath(path) => DecodeSourceConfig::from_path(path),
                SessionSourceKind::ResolvedStream(stream) => {
                    DecodeSourceConfig::from_resolved_stream(stream)
                }
            }
        };
        config = config.with_seek_position_ms(seek_position_ms);
        if let Some(ref bin) = self.source.ffmpeg_bin {
            config = config.with_ffmpeg_bin(bin);
        }
        config
    }

    pub(crate) fn buffered_ms(&self, duration_ms: Option<u64>, position_ms: u64) -> Option<u64> {
        match &self.source.kind {
            SessionSourceKind::LocalPath(_) => duration_ms,
            SessionSourceKind::ResolvedStream(_) => self
                .stream_cache
                .as_ref()
                .and_then(|cache| cache.estimated_buffered_ms(duration_ms, position_ms)),
        }
    }

    pub(crate) fn ncm_duration_ms(&self) -> Option<u64> {
        self.ncm_lease
            .as_ref()
            .and_then(|lease| lease.metadata())
            .and_then(|meta| meta.duration_ms)
    }

    pub(crate) fn revoke_lease(&mut self) {
        if let Some(lease) = self.ncm_lease.take() {
            lease.revoke();
        }
    }
}

impl Drop for PreparedMediaSource {
    fn drop(&mut self) {
        self.revoke_lease();
    }
}

fn file_starts_with_ncm_magic(path: &Path) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut header = [0_u8; 8];
    if file.read_exact(&mut header).is_err() {
        return false;
    }
    has_ncm_magic(&header)
}
