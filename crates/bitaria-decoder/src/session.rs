use std::ffi::OsString;
use std::io::{self, BufReader, Read};
use std::path::Path;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use bitaria_protocol::{AuthoritativeStreamFormat, SampleBitDepth};

use crate::config::{DecodeSourceConfig, DecoderError};
use crate::probe::{
    StderrProbeSnapshot, WavDataHeader, probe_wav_data_header, spawn_stderr_reader,
};

const PIPE_BUFFER_CAPACITY: usize = 64 * 1024;
const STDERR_PROBE_TIMEOUT: Duration = Duration::from_secs(3);

struct RunningFfmpegProcess {
    child: Child,
    stdout: Option<BufReader<ChildStdout>>,
    stderr_state: Arc<Mutex<StderrProbeSnapshot>>,
    stderr_thread: Option<JoinHandle<()>>,
    child_reaped: bool,
}

impl RunningFfmpegProcess {
    fn probe_with_wav(
        program: &Path,
        args: &[OsString],
    ) -> Result<(Self, WavDataHeader), DecoderError> {
        let mut command = Command::new(program);
        command
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = command.spawn().map_err(|err| {
            if err.kind() == io::ErrorKind::NotFound {
                DecoderError::FfmpegNotFound(program.display().to_string())
            } else {
                DecoderError::SpawnFailed(format!("{}: {err}", program.display()))
            }
        })?;

        let stdout = child.stdout.take().ok_or_else(|| {
            let _ = child.kill();
            let _ = child.wait();
            DecoderError::SpawnFailed("ffmpeg stdout pipe was not captured".to_string())
        })?;
        let stderr = child.stderr.take().ok_or_else(|| {
            let _ = child.kill();
            let _ = child.wait();
            DecoderError::SpawnFailed("ffmpeg stderr pipe was not captured".to_string())
        })?;

        let (stderr_state, ready_rx, stderr_thread) = spawn_stderr_reader(stderr);
        let mut process = Self {
            child,
            stdout: Some(BufReader::with_capacity(PIPE_BUFFER_CAPACITY, stdout)),
            stderr_state,
            stderr_thread: Some(stderr_thread),
            child_reaped: false,
        };

        let wav_res = {
            let reader = process
                .stdout
                .as_mut()
                .expect("stdout reader initialized above");
            probe_wav_data_header(reader)
        };

        let _ = ready_rx.recv_timeout(STDERR_PROBE_TIMEOUT);

        match wav_res {
            Ok(wav_header) => Ok((process, wav_header)),
            Err(header_err) => {
                let failure = process.inspect_startup_failure(header_err);
                process.terminate();
                Err(failure)
            }
        }
    }

    fn snapshot_stderr(&self) -> StderrProbeSnapshot {
        self.stderr_state
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    fn inspect_startup_failure(&mut self, fallback: DecoderError) -> DecoderError {
        self.stdout.take();
        let mut status = None;
        for _ in 0..20 {
            match self.child.try_wait() {
                Ok(Some(exited)) => {
                    status = Some(exited);
                    break;
                }
                Ok(None) => std::thread::sleep(Duration::from_millis(10)),
                Err(_) => break,
            }
        }
        if status.is_none() {
            let _ = self.child.kill();
            status = self.child.wait().ok();
        }
        self.child_reaped = status.is_some();
        if let Some(handle) = self.stderr_thread.take() {
            let _ = handle.join();
        }
        let snapshot = self.snapshot_stderr();
        if snapshot.http_forbidden {
            return DecoderError::HttpForbidden;
        }
        if let Some(exit_status) = status
            && !exit_status.success()
        {
            return DecoderError::ProcessFailed {
                exit_code: exit_status.code(),
                stderr_tail: snapshot.stderr_tail(),
            };
        }
        fallback
    }

    fn wait_and_verify_clean_eof(&mut self) -> Result<(), DecoderError> {
        if self.child_reaped {
            return Ok(());
        }
        self.stdout.take();
        let exit_status = self.child.wait().map_err(|err| {
            DecoderError::UpstreamIo(format!("failed waiting for ffmpeg exit: {err}"))
        })?;
        self.child_reaped = true;
        if let Some(handle) = self.stderr_thread.take() {
            let _ = handle.join();
        }
        let snapshot = self.snapshot_stderr();
        if !exit_status.success() {
            if snapshot.http_forbidden {
                return Err(DecoderError::HttpForbidden);
            }
            return Err(DecoderError::ProcessFailed {
                exit_code: exit_status.code(),
                stderr_tail: snapshot.stderr_tail(),
            });
        }
        Ok(())
    }

    fn terminate(&mut self) {
        self.stdout.take();
        if !self.child_reaped {
            let _ = self.child.kill();
            let _ = self.child.wait();
            self.child_reaped = true;
        }
        if let Some(handle) = self.stderr_thread.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for RunningFfmpegProcess {
    fn drop(&mut self) {
        self.terminate();
    }
}

pub struct FfmpegDecodeSession {
    process: RunningFfmpegProcess,
    format: AuthoritativeStreamFormat,
    pipe_channels: u16,
    remaining_data_bytes: Option<u64>,
    pending_bytes: [u8; 8],
    pending_len: usize,
    raw_buffer: Vec<u8>,
    eof_reached: bool,
}

impl FfmpegDecodeSession {
    pub fn spawn(config: DecodeSourceConfig) -> Result<Self, DecoderError> {
        let program = config.resolve_ffmpeg_program();
        let initial_args = config.build_ffmpeg_args(false)?;
        let (mut process, mut wav_header) =
            RunningFfmpegProcess::probe_with_wav(&program, &initial_args)?;
        let snapshot = process.snapshot_stderr();
        let source_channels = wav_header.channels;
        let mut source_sample_rate_hz = wav_header.sample_rate_hz;

        if source_channels > 2 {
            process.terminate();
            let downmix_args = config.build_ffmpeg_args(true)?;
            let (downmix_process, downmix_wav) =
                RunningFfmpegProcess::probe_with_wav(&program, &downmix_args)?;
            if downmix_wav.channels != 2 {
                return Err(DecoderError::HeaderProbeFailed(format!(
                    "expected 2-channel downmix pipe after -ac 2, got {}",
                    downmix_wav.channels
                )));
            }
            source_sample_rate_hz = downmix_wav.sample_rate_hz;
            process = downmix_process;
            wav_header = downmix_wav;
        }

        let valid_bits = snapshot.valid_bits.unwrap_or(32);
        let bit_depth = SampleBitDepth::from_valid_bits(valid_bits);
        let codec_name = snapshot.codec_name.unwrap_or_else(|| "unknown".to_string());

        let format = AuthoritativeStreamFormat {
            sample_rate_hz: source_sample_rate_hz,
            valid_bits,
            bit_depth,
            channels: source_channels,
            codec_name,
            duration_ms: snapshot.duration_ms,
        };
        format.validate()?;

        Ok(Self {
            process,
            format,
            pipe_channels: wav_header.channels,
            remaining_data_bytes: wav_header.data_byte_limit,
            pending_bytes: [0_u8; 8],
            pending_len: 0,
            raw_buffer: Vec::with_capacity(16 * 1024),
            eof_reached: false,
        })
    }

    pub fn format(&self) -> &AuthoritativeStreamFormat {
        &self.format
    }

    pub fn output_channels(&self) -> u16 {
        2
    }

    pub fn read_samples(&mut self, out: &mut [i32]) -> Result<usize, DecoderError> {
        let max_frames = out.len() / 2;
        if max_frames == 0 || self.eof_reached {
            return Ok(0);
        }

        let pipe_frame_bytes = usize::from(self.pipe_channels) * 4;
        let mut target_bytes = max_frames * pipe_frame_bytes;
        if let Some(remaining) = self.remaining_data_bytes {
            let pipe_cap = usize::try_from(remaining).unwrap_or(usize::MAX);
            let total_cap = self.pending_len.saturating_add(pipe_cap);
            target_bytes = target_bytes.min(total_cap);
            if target_bytes == 0 {
                self.eof_reached = true;
                self.process.wait_and_verify_clean_eof()?;
                return Ok(0);
            }
            if total_cap < pipe_frame_bytes {
                self.eof_reached = true;
                self.process.wait_and_verify_clean_eof()?;
                return Err(DecoderError::UpstreamIo(format!(
                    "truncated PCM frame at stream end ({total_cap} trailing bytes)"
                )));
            }
        }

        self.raw_buffer.clear();
        self.raw_buffer.resize(target_bytes, 0);
        let carry = self.pending_len.min(target_bytes);
        self.raw_buffer[..carry].copy_from_slice(&self.pending_bytes[..carry]);
        if carry < self.pending_len {
            self.pending_bytes.copy_within(carry..self.pending_len, 0);
        }
        self.pending_len -= carry;

        let mut filled = carry;
        let mut hit_stream_eof = false;

        while filled < pipe_frame_bytes {
            let read_res = match self.process.stdout.as_mut() {
                Some(reader) => reader.read(&mut self.raw_buffer[filled..target_bytes]),
                None => Ok(0),
            };
            let n = match read_res {
                Ok(n) => n,
                Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                Err(err) => {
                    return Err(DecoderError::UpstreamIo(format!(
                        "failed reading PCM stream from ffmpeg stdout: {err}"
                    )));
                }
            };
            if n == 0 {
                hit_stream_eof = true;
                break;
            }
            filled += n;
            if let Some(remaining) = self.remaining_data_bytes.as_mut() {
                *remaining = remaining.saturating_sub(n as u64);
                if *remaining == 0 {
                    hit_stream_eof = true;
                    break;
                }
            }
        }

        let complete_frames = filled / pipe_frame_bytes;
        let consumed_bytes = complete_frames * pipe_frame_bytes;
        let leftover = filled - consumed_bytes;

        if leftover > 0 {
            let old_pending = self.pending_len;
            if old_pending > 0 {
                self.pending_bytes.copy_within(0..old_pending, leftover);
            }
            self.pending_bytes[..leftover]
                .copy_from_slice(&self.raw_buffer[consumed_bytes..filled]);
            self.pending_len = leftover + old_pending;
        }

        if complete_frames == 0 && hit_stream_eof {
            self.eof_reached = true;
            self.process.wait_and_verify_clean_eof()?;
            if self.pending_len > 0 {
                return Err(DecoderError::UpstreamIo(format!(
                    "truncated PCM frame at stream end ({} trailing bytes)",
                    self.pending_len
                )));
            }
            return Ok(0);
        }

        if self.pipe_channels == 1 {
            for frame_idx in 0..complete_frames {
                let base = frame_idx * 4;
                let sample = i32::from_le_bytes([
                    self.raw_buffer[base],
                    self.raw_buffer[base + 1],
                    self.raw_buffer[base + 2],
                    self.raw_buffer[base + 3],
                ]);
                out[frame_idx * 2] = sample;
                out[frame_idx * 2 + 1] = sample;
            }
        } else {
            for frame_idx in 0..complete_frames {
                let base = frame_idx * 8;
                let left = i32::from_le_bytes([
                    self.raw_buffer[base],
                    self.raw_buffer[base + 1],
                    self.raw_buffer[base + 2],
                    self.raw_buffer[base + 3],
                ]);
                let right = i32::from_le_bytes([
                    self.raw_buffer[base + 4],
                    self.raw_buffer[base + 5],
                    self.raw_buffer[base + 6],
                    self.raw_buffer[base + 7],
                ]);
                out[frame_idx * 2] = left;
                out[frame_idx * 2 + 1] = right;
            }
        }

        Ok(complete_frames * 2)
    }
}

impl Drop for FfmpegDecodeSession {
    fn drop(&mut self) {
        self.process.terminate();
    }
}
