use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use bitaria_output::{
    AudioOutputSink, DEFAULT_CONTROL_PIPE_NAME, DEFAULT_SHARED_RING_NAME, DualModeAudioOutput,
    ExternalHostTransport, FallbackSharedSink, HOST_IPC_PROTOCOL_VERSION, HostControlErrorPayload,
    HostControlRequest, HostControlResponse, OutputError, PcmRingConsumer, PcmRingProducer,
    RING_HEADER_BYTES, RING_MAGIC, RING_VERSION, SharedPcmRing, WireOperatingMode,
    WireSignalPathState, WireStreamFormat, decode_control_request_line,
    decode_control_response_line, encode_control_request_line, encode_control_response_line,
    new_platform_dual_mode_output,
};
use bitaria_protocol::{
    AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind, SampleBitDepth,
    SignalPathSnapshot,
};

fn assert_offline_fallback_snapshot(snap: &SignalPathSnapshot) {
    assert!(!snap.external_host_connected);
    assert_eq!(snap.output_route, OutputRouteKind::WindowsSharedFallback);
    assert_eq!(snap.host_state, HostOperatingState::OfflineSharedFallback);
}

fn assert_gaming_bypass_snapshot(snap: &SignalPathSnapshot) {
    assert!(snap.external_host_connected);
    assert_eq!(snap.output_route, OutputRouteKind::WindowsSharedFallback);
    assert_eq!(snap.host_state, HostOperatingState::GamingBypass);
}

fn sample_format(
    sample_rate_hz: u32,
    valid_bits: u16,
    bit_depth: SampleBitDepth,
    channels: u16,
) -> AuthoritativeStreamFormat {
    AuthoritativeStreamFormat {
        sample_rate_hz,
        valid_bits,
        bit_depth,
        channels,
        codec_name: "flac".to_string(),
        duration_ms: Some(180_000),
    }
}

fn wire_fmt(sample_rate_hz: u32, bit_depth: SampleBitDepth, channels: u16) -> WireStreamFormat {
    WireStreamFormat {
        sample_rate_hz,
        bit_depth,
        channels,
    }
}

#[test]
fn endpoint_constants_and_control_frame_wire_roundtrip() {
    assert_eq!(DEFAULT_CONTROL_PIPE_NAME, r"\\.\pipe\daclock-control-v1");
    assert_eq!(DEFAULT_SHARED_RING_NAME, r"Local\daclock-pcm-ring-v1");
    assert_eq!(HOST_IPC_PROTOCOL_VERSION, 1);

    let requests = [
        (
            HostControlRequest::Hello {
                protocol_version: 1,
                client_name: "bitaria".to_string(),
            },
            r#"{"type":"hello","protocol_version":1,"client_name":"bitaria"}"#,
        ),
        (
            HostControlRequest::ConfigureStream {
                format: wire_fmt(192_000, SampleBitDepth::Pcm24, 2),
                generation: 7,
            },
            concat!(
                r#"{"type":"configure_stream","#,
                r#""format":{"sample_rate_hz":192000,"bit_depth":"pcm24","channels":2},"#,
                r#""generation":7}"#,
            ),
        ),
        (HostControlRequest::Pause, r#"{"type":"pause"}"#),
        (
            HostControlRequest::Flush { generation: 8 },
            r#"{"type":"flush","generation":8}"#,
        ),
        (
            HostControlRequest::GetSignalPath,
            r#"{"type":"get_signal_path"}"#,
        ),
    ];

    for (req, expected_json) in requests {
        let encoded = encode_control_request_line(&req).expect("encode request line");
        assert!(encoded.ends_with('\n'));
        assert_eq!(encoded.trim_end_matches('\n'), expected_json);
        let decoded = decode_control_request_line(&encoded).expect("decode request line");
        assert_eq!(decoded, req);
    }

    let responses = [
        (
            HostControlResponse::Ack {
                protocol_version: 1,
            },
            r#"{"type":"ack","protocol_version":1}"#,
        ),
        (
            HostControlResponse::SignalPath {
                state: WireSignalPathState {
                    source_format: Some(wire_fmt(96_000, SampleBitDepth::Pcm32, 2)),
                    hardware_sample_rate_hz: 48_000,
                    integer_downsampled: true,
                    operating_mode: WireOperatingMode::SilentBypassBitPerfect,
                    client_connected: true,
                    generation: 3,
                },
            },
            concat!(
                r#"{"type":"signal_path","state":{"#,
                r#""source_format":{"sample_rate_hz":96000,"bit_depth":"pcm32","channels":2},"#,
                r#""hardware_sample_rate_hz":48000,"integer_downsampled":true,"#,
                r#""operating_mode":"silent_bypass_bit_perfect","client_connected":true,"#,
                r#""generation":3}}"#,
            ),
        ),
        (
            HostControlResponse::Error {
                error: HostControlErrorPayload {
                    code: "bad_format".to_string(),
                    message: "unsupported channel count".to_string(),
                },
            },
            concat!(
                r#"{"type":"error","error":{"#,
                r#""code":"bad_format","message":"unsupported channel count"}}"#,
            ),
        ),
    ];

    for (resp, expected_json) in responses {
        let encoded = encode_control_response_line(&resp).expect("encode response line");
        assert!(encoded.ends_with('\n'));
        assert_eq!(encoded.trim_end_matches('\n'), expected_json);
        let decoded = decode_control_response_line(&encoded).expect("decode response line");
        assert_eq!(decoded, resp);
    }

    for (mode, wire_text) in [
        (
            WireOperatingMode::SilentBypassBitPerfect,
            "\"silent_bypass_bit_perfect\"",
        ),
        (
            WireOperatingMode::SoftLimitedMixing,
            "\"soft_limited_mixing\"",
        ),
        (WireOperatingMode::FocusExclusive, "\"focus_exclusive\""),
        (WireOperatingMode::GamingBypass, "\"gaming_bypass\""),
    ] {
        assert_eq!(serde_json::to_string(&mode).unwrap(), wire_text);
    }

    for (depth, wire_text) in [
        (SampleBitDepth::Pcm16, "\"pcm16\""),
        (SampleBitDepth::Pcm24, "\"pcm24\""),
        (SampleBitDepth::Pcm32, "\"pcm32\""),
    ] {
        assert_eq!(serde_json::to_string(&depth).unwrap(), wire_text);
    }
}

#[test]
fn shared_ring_binary_layout_and_raw_attach_validation() {
    let default_fmt = wire_fmt(48_000, SampleBitDepth::Pcm24, 2);
    assert!(SharedPcmRing::new_owned(0, default_fmt).is_err());
    assert!(SharedPcmRing::new_owned(100, default_fmt).is_err());

    let init_fmt = wire_fmt(96_000, SampleBitDepth::Pcm24, 2);
    let ring = SharedPcmRing::new_owned(64, init_fmt).expect("create owned ring");
    assert_eq!(ring.as_mut_ptr() as usize % 64, 0);
    assert_eq!(ring.byte_len(), RING_HEADER_BYTES + 64 * 4);

    let header = ring.header();
    assert_eq!(header.meta.magic.load(Ordering::Acquire), RING_MAGIC);
    assert_eq!(header.meta.version.load(Ordering::Acquire), RING_VERSION);
    assert_eq!(header.meta.capacity_samples.load(Ordering::Acquire), 64);
    assert_eq!(header.meta.channels.load(Ordering::Acquire), 2);
    assert_eq!(header.meta.sample_rate_hz.load(Ordering::Acquire), 96_000);
    assert_eq!(header.meta.bit_depth.load(Ordering::Acquire), 24);
    assert_eq!(header.meta.meta_seq.load(Ordering::Acquire), 2);
    assert_eq!(header.meta.reset_index.load(Ordering::Acquire), 0);
    assert_eq!(header.producer.write_index.load(Ordering::Acquire), 0);
    assert_eq!(header.consumer.read_index.load(Ordering::Acquire), 0);

    let base_addr = ring.as_mut_ptr() as usize;
    assert_eq!((&header.producer as *const _) as usize - base_addr, 64);
    assert_eq!((&header.consumer as *const _) as usize - base_addr, 128);
    assert_eq!(ring.slots().as_ptr() as usize - base_addr, 192);

    let attached = unsafe { SharedPcmRing::from_raw_parts(ring.as_mut_ptr(), ring.byte_len()) }
        .expect("attach raw ring");
    let mut prod = ring.producer();
    let mut cons = attached.consumer();

    let samples = [0x1234_5600_i32, -0x6543_2100_i32, i32::MAX, i32::MIN];
    assert_eq!(prod.write_samples(&samples), 4);

    let mut read_buf = [0_i32; 4];
    let outcome = cons
        .read_samples(&mut read_buf)
        .expect("read attached ring");
    assert_eq!(outcome.samples_read, 4);
    assert_eq!(outcome.generation, 1);
    assert_eq!(outcome.format, init_fmt);
    assert_eq!(read_buf, samples);

    let unaligned_err =
        unsafe { SharedPcmRing::from_raw_parts(ring.as_mut_ptr().add(4), ring.byte_len() - 4) };
    assert!(unaligned_err.is_err());

    let short_err =
        unsafe { SharedPcmRing::from_raw_parts(ring.as_mut_ptr(), RING_HEADER_BYTES + 8) };
    assert!(short_err.is_err());
}

#[test]
fn shared_ring_preserves_16_24_32_bit_exact_integer_samples() {
    let ring = SharedPcmRing::new_owned(32, wire_fmt(44_100, SampleBitDepth::Pcm16, 2))
        .expect("create ring");
    let mut producer = ring.producer();
    let mut consumer = ring.consumer();

    let p16: &[i32] = &[
        0,
        1 << 16,
        (-1) << 16,
        32_767 << 16,
        (-32_768) << 16,
        12_345,
        -23_456,
        99_999,
    ];
    let p24: &[i32] = &[
        0x1234_5600,
        -0x6543_2100,
        0x7FFF_FF00,
        -0x8000_0000,
        0x100,
        -0x100,
    ];
    let p32: &[i32] = &[i32::MIN, -1, 0, 1, 0x55AA_55AA, -0x2555_AAAB, i32::MAX, 42];
    let cases = [
        (wire_fmt(44_100, SampleBitDepth::Pcm16, 2), 16_u32, p16),
        (wire_fmt(96_000, SampleBitDepth::Pcm24, 2), 24_u32, p24),
        (wire_fmt(192_000, SampleBitDepth::Pcm32, 2), 32_u32, p32),
    ];

    for (fmt, expected_bits, pattern) in cases {
        let generation = producer.reset_generation(fmt).expect("reset generation");
        assert_eq!(
            ring.header().meta.bit_depth.load(Ordering::Acquire),
            expected_bits
        );
        assert_eq!(producer.write_samples(pattern), pattern.len());

        let mut out = vec![0_i32; pattern.len()];
        let outcome = consumer.read_samples(&mut out).expect("read exact samples");
        assert_eq!(outcome.generation, generation);
        assert_eq!(outcome.format, fmt);
        assert_eq!(outcome.samples_read, pattern.len());
        assert_eq!(out, pattern);
    }
}

#[test]
fn shared_ring_concurrent_wraparound_and_cross_generation_isolation() {
    let init_fmt = wire_fmt(48_000, SampleBitDepth::Pcm16, 2);
    let ring = SharedPcmRing::new_owned(64, init_fmt).expect("create small wraparound ring");

    {
        let mut prod = ring.producer();
        let mut cons = ring.consumer();
        let gen1_full: Vec<i32> = (0..64).map(|i| 0x1000 + i).collect();
        assert_eq!(prod.write_samples(&gen1_full), 64);

        let gen2_fmt = wire_fmt(96_000, SampleBitDepth::Pcm24, 2);
        assert_eq!(prod.reset_generation(gen2_fmt).expect("reset to gen2"), 2);

        let gen2_samples: Vec<i32> = (0..24).map(|i| 0x2000 + i).collect();
        assert_eq!(prod.write_samples(&gen2_samples), 24);

        let mut out = vec![0_i32; 64];
        let outcome = cons.read_samples(&mut out).expect("read after reset");
        assert_eq!(outcome.generation, 2);
        assert_eq!(outcome.format, gen2_fmt);
        assert_eq!(outcome.samples_read, 24);
        assert_eq!(&out[..24], &gen2_samples[..]);
    }

    let concurrent_ring = SharedPcmRing::new_owned(64, init_fmt).expect("create concurrent ring");
    let mut producer = concurrent_ring.producer();
    let mut consumer = concurrent_ring.consumer();
    let done = Arc::new(AtomicBool::new(false));
    let done_flag = Arc::clone(&done);

    let reader_handle = thread::spawn(move || {
        let mut buf = [0_i32; 19];
        let mut highest_gen = 0_u64;
        let mut total_read = 0_usize;
        let mut last_seq_in_gen: Option<(u64, i32)> = None;

        loop {
            let is_done = done_flag.load(Ordering::Acquire);
            let outcome = consumer.read_samples(&mut buf).expect("concurrent read");
            if outcome.samples_read == 0 {
                if is_done {
                    break;
                }
                std::hint::spin_loop();
                continue;
            }

            assert!(outcome.generation >= highest_gen);
            highest_gen = outcome.generation;

            let expected_rate = match outcome.generation % 3 {
                0 => 192_000,
                1 => 44_100,
                _ => 96_000,
            };
            assert_eq!(outcome.format.sample_rate_hz, expected_rate);

            for &sample in &buf[..outcome.samples_read] {
                let encoded_gen = ((sample >> 20) & 0x7FF) as u64;
                let encoded_seq = sample & 0xF_FFFF;
                assert_eq!(encoded_gen, outcome.generation);
                if let Some((prev_gen, prev_seq)) = last_seq_in_gen
                    && prev_gen == encoded_gen
                {
                    assert_eq!(encoded_seq, prev_seq + 1);
                }
                last_seq_in_gen = Some((encoded_gen, encoded_seq));
            }
            total_read += outcome.samples_read;
        }

        assert!(total_read > 2_000);
        assert!(highest_gen >= 20);
    });

    for round in 0..24_u64 {
        let target_gen = round + 2;
        let sample_rate_hz = match target_gen % 3 {
            0 => 192_000,
            1 => 44_100,
            _ => 96_000,
        };
        let depth = match round % 3 {
            0 => SampleBitDepth::Pcm16,
            1 => SampleBitDepth::Pcm24,
            _ => SampleBitDepth::Pcm32,
        };
        let new_gen = producer
            .reset_generation(wire_fmt(sample_rate_hz, depth, 2))
            .expect("concurrent reset_generation");
        assert_eq!(new_gen, target_gen);

        let samples: Vec<i32> = (0..300_i32)
            .map(|seq| ((new_gen as i32) << 20) | seq)
            .collect();

        let mut offset = 0;
        while offset < samples.len() {
            let end = (offset + 18).min(samples.len());
            let written = producer.write_samples(&samples[offset..end]);
            if written == 0 {
                thread::yield_now();
            } else {
                offset += written;
            }
        }
    }

    thread::sleep(Duration::from_millis(10));
    done.store(true, Ordering::Release);
    reader_handle.join().expect("reader thread clean exit");
}

struct MockHostState {
    online: bool,
    paused: bool,
    hardware_sample_rate_hz: u32,
    integer_downsampled: bool,
    operating_mode: WireOperatingMode,
    source_format: Option<WireStreamFormat>,
    generation: u64,
    requests: Vec<HostControlRequest>,
    ring: SharedPcmRing,
}

impl MockHostState {
    fn new(online: bool) -> Self {
        let ring = SharedPcmRing::new_owned(256, wire_fmt(48_000, SampleBitDepth::Pcm32, 2))
            .expect("create mock host ring");
        Self {
            online,
            paused: false,
            hardware_sample_rate_hz: 96_000,
            integer_downsampled: false,
            operating_mode: WireOperatingMode::SilentBypassBitPerfect,
            source_format: None,
            generation: 1,
            requests: Vec::new(),
            ring,
        }
    }

    fn set_runtime(
        &mut self,
        online: bool,
        rate_hz: u32,
        downsampled: bool,
        mode: WireOperatingMode,
    ) {
        self.online = online;
        self.hardware_sample_rate_hz = rate_hz;
        self.integer_downsampled = downsampled;
        self.operating_mode = mode;
    }

    fn signal_path_response(&self) -> HostControlResponse {
        HostControlResponse::SignalPath {
            state: WireSignalPathState {
                source_format: self.source_format,
                hardware_sample_rate_hz: self.hardware_sample_rate_hz,
                integer_downsampled: self.integer_downsampled,
                operating_mode: self.operating_mode,
                client_connected: true,
                generation: self.generation,
            },
        }
    }

    fn drain_ring_samples(&self) -> (u64, Vec<i32>) {
        let mut consumer: PcmRingConsumer = self.ring.consumer();
        let mut out = vec![0_i32; 256];
        let outcome = consumer.read_samples(&mut out).expect("drain mock ring");
        out.truncate(outcome.samples_read);
        (outcome.generation, out)
    }
}

struct MockExternalHostTransport {
    shared: Arc<Mutex<MockHostState>>,
    connected: bool,
    producer: Option<PcmRingProducer>,
}

impl MockExternalHostTransport {
    fn new(shared: Arc<Mutex<MockHostState>>) -> Self {
        Self {
            shared,
            connected: false,
            producer: None,
        }
    }
}

impl ExternalHostTransport for MockExternalHostTransport {
    fn is_connected(&self) -> bool {
        self.connected
    }

    fn connect(&mut self) -> Result<(), OutputError> {
        let guard = self.shared.lock().unwrap();
        if !guard.online {
            self.connected = false;
            self.producer = None;
            return Err(OutputError::HostDisconnected("mock host offline".into()));
        }
        self.connected = true;
        self.producer = Some(guard.ring.producer());
        Ok(())
    }

    fn disconnect(&mut self) {
        self.connected = false;
        self.producer = None;
    }

    fn send_control(
        &mut self,
        request: &HostControlRequest,
    ) -> Result<HostControlResponse, OutputError> {
        let mut guard = self.shared.lock().unwrap();
        if !self.connected || !guard.online {
            self.connected = false;
            self.producer = None;
            return Err(OutputError::HostDisconnected(
                "mock pipe disconnected".into(),
            ));
        }
        guard.requests.push(request.clone());
        match request {
            HostControlRequest::Hello {
                protocol_version, ..
            } => Ok(HostControlResponse::Ack {
                protocol_version: *protocol_version,
            }),
            HostControlRequest::ConfigureStream { format, generation } => {
                guard.source_format = Some(*format);
                guard.generation = *generation;
                guard.paused = false;
                Ok(guard.signal_path_response())
            }
            HostControlRequest::Flush { generation } => {
                guard.generation = *generation;
                Ok(guard.signal_path_response())
            }
            HostControlRequest::Pause => {
                guard.paused = true;
                Ok(guard.signal_path_response())
            }
            HostControlRequest::GetSignalPath => Ok(guard.signal_path_response()),
        }
    }

    fn reset_ring_generation(&mut self, format: WireStreamFormat) -> Result<u64, OutputError> {
        let online = self.shared.lock().unwrap().online;
        if !self.connected || !online {
            self.disconnect();
            return Err(OutputError::HostDisconnected("mock host offline".into()));
        }
        self.producer
            .as_mut()
            .ok_or_else(|| OutputError::HostDisconnected("missing producer".into()))?
            .reset_generation(format)
    }

    fn write_ring_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let online = self.shared.lock().unwrap().online;
        if !self.connected || !online {
            self.disconnect();
            return Err(OutputError::HostDisconnected("mock host offline".into()));
        }
        Ok(self
            .producer
            .as_mut()
            .ok_or_else(|| OutputError::HostDisconnected("missing producer".into()))?
            .write_samples(samples))
    }
}

#[derive(Default)]
struct RecordingFallbackState {
    configured_formats: Vec<AuthoritativeStreamFormat>,
    written_samples: Vec<i32>,
    pause_calls: usize,
    flush_calls: usize,
    current_rate: Option<u32>,
}

struct RecordingFallbackSink {
    state: Arc<Mutex<RecordingFallbackState>>,
}

impl RecordingFallbackSink {
    fn new(state: Arc<Mutex<RecordingFallbackState>>) -> Self {
        Self { state }
    }
}

impl FallbackSharedSink for RecordingFallbackSink {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError> {
        format.validate()?;
        let mut guard = self.state.lock().unwrap();
        guard.current_rate = Some(format.sample_rate_hz);
        guard.configured_formats.push(format.clone());
        Ok(())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let mut guard = self.state.lock().unwrap();
        if guard.current_rate.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        guard.written_samples.extend_from_slice(samples);
        Ok(samples.len())
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        self.state.lock().unwrap().pause_calls += 1;
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        self.state.lock().unwrap().flush_calls += 1;
        Ok(())
    }

    fn hardware_sample_rate_hz(&self) -> Option<u32> {
        self.state.lock().unwrap().current_rate
    }
}

#[test]
fn dual_mode_external_host_passthrough_and_integer_downsampled_mapping() {
    let host_state = Arc::new(Mutex::new(MockHostState::new(true)));
    let fallback_state = Arc::new(Mutex::new(RecordingFallbackState::default()));

    let mut sink = DualModeAudioOutput::new(
        MockExternalHostTransport::new(Arc::clone(&host_state)),
        RecordingFallbackSink::new(Arc::clone(&fallback_state)),
    );

    let fmt_96k = sample_format(96_000, 24, SampleBitDepth::Pcm24, 2);
    let snap = sink.configure_stream(&fmt_96k).expect("configure 96k");
    assert!(snap.external_host_connected);
    assert_eq!(snap.output_route, OutputRouteKind::ExternalHostBitPerfect);
    assert_eq!(snap.host_state, HostOperatingState::SilentBypassBitPerfect);
    assert_eq!(snap.hardware_sample_rate_hz, Some(96_000));
    assert_eq!(snap.authoritative_format.as_ref(), Some(&fmt_96k));
    let gen_first = snap.stream_generation;
    assert!(gen_first >= 2);

    let pcm = [101_i32, -101, 202, -202];
    sink.write_all_samples(&pcm).expect("write samples to host");

    let (_, host_pcm) = host_state.lock().unwrap().drain_ring_samples();
    assert_eq!(host_pcm, pcm);
    assert!(fallback_state.lock().unwrap().written_samples.is_empty());

    let flushed = sink.flush().expect("flush external host");
    assert!(flushed.stream_generation > gen_first);

    host_state
        .lock()
        .unwrap()
        .set_runtime(true, 96_000, true, WireOperatingMode::FocusExclusive);

    let fmt_192k = sample_format(192_000, 24, SampleBitDepth::Pcm24, 2);
    let snap_adapted = sink
        .configure_stream(&fmt_192k)
        .expect("configure 192k integer downsampled");
    assert!(snap_adapted.external_host_connected);
    assert_eq!(
        snap_adapted.output_route,
        OutputRouteKind::ExternalHostRateAdapted {
            integer_divisor: true
        }
    );
    assert_eq!(snap_adapted.host_state, HostOperatingState::FocusExclusive);
    assert_eq!(snap_adapted.hardware_sample_rate_hz, Some(96_000));
}

#[test]
fn dual_mode_fallbacks_on_gaming_bypass_or_disconnect_and_recovers_automatically() {
    let host_state = Arc::new(Mutex::new(MockHostState::new(false)));
    let fallback_state = Arc::new(Mutex::new(RecordingFallbackState::default()));

    let mut sink = DualModeAudioOutput::new(
        MockExternalHostTransport::new(Arc::clone(&host_state)),
        RecordingFallbackSink::new(Arc::clone(&fallback_state)),
    )
    .with_reconnect_interval(Duration::ZERO);

    let fmt_44k = sample_format(44_100, 16, SampleBitDepth::Pcm16, 2);
    let snap_offline = sink
        .configure_stream(&fmt_44k)
        .expect("configure while offline");
    assert_offline_fallback_snapshot(&snap_offline);

    sink.write_all_samples(&[11, 22, 33, 44])
        .expect("write to fallback");
    assert_eq!(
        fallback_state.lock().unwrap().written_samples,
        vec![11, 22, 33, 44]
    );

    host_state.lock().unwrap().set_runtime(
        true,
        44_100,
        false,
        WireOperatingMode::SilentBypassBitPerfect,
    );

    sink.write_all_samples(&[55, 66])
        .expect("auto promote write");
    let promoted = sink.refresh_signal_path();
    assert!(promoted.external_host_connected);
    assert_eq!(
        promoted.output_route,
        OutputRouteKind::ExternalHostBitPerfect
    );
    assert_eq!(
        promoted.host_state,
        HostOperatingState::SilentBypassBitPerfect
    );
    let (_, host_samples) = host_state.lock().unwrap().drain_ring_samples();
    assert_eq!(host_samples, vec![55, 66]);
    assert_eq!(
        fallback_state.lock().unwrap().written_samples,
        vec![11, 22, 33, 44]
    );

    host_state.lock().unwrap().operating_mode = WireOperatingMode::GamingBypass;

    let snap_gaming = sink.refresh_signal_path();
    assert_gaming_bypass_snapshot(&snap_gaming);

    sink.write_all_samples(&[77, 88])
        .expect("write during gaming bypass");
    assert_eq!(
        fallback_state.lock().unwrap().written_samples,
        vec![11, 22, 33, 44, 77, 88]
    );

    host_state.lock().unwrap().set_runtime(
        true,
        48_000,
        false,
        WireOperatingMode::SoftLimitedMixing,
    );

    let fmt_48k = sample_format(48_000, 24, SampleBitDepth::Pcm24, 2);
    let snap_back = sink
        .configure_stream(&fmt_48k)
        .expect("recover on next track configure");
    assert!(snap_back.external_host_connected);
    assert_eq!(
        snap_back.output_route,
        OutputRouteKind::ExternalHostBitPerfect
    );
    assert_eq!(snap_back.host_state, HostOperatingState::SoftLimitedMixing);

    host_state.lock().unwrap().online = false;

    sink.write_all_samples(&[99, 100])
        .expect("seamless fallback when pipe drops mid-stream");
    let snap_dropped = sink.refresh_signal_path();
    assert_offline_fallback_snapshot(&snap_dropped);
    assert_eq!(
        fallback_state.lock().unwrap().written_samples,
        vec![11, 22, 33, 44, 77, 88, 99, 100]
    );

    let paused = sink.pause().expect("pause fallback");
    assert!(!paused.external_host_connected);
    let flushed_fb = sink.flush().expect("flush fallback");
    assert!(flushed_fb.stream_generation > paused.stream_generation);
}

#[test]
fn non_integer_rate_adapted_and_platform_default_sink_lifecycle() {
    let host_state = Arc::new(Mutex::new(MockHostState::new(true)));
    host_state.lock().unwrap().set_runtime(
        true,
        48_000,
        false,
        WireOperatingMode::SoftLimitedMixing,
    );
    let fallback_state = Arc::new(Mutex::new(RecordingFallbackState::default()));
    let mut sink = DualModeAudioOutput::new(
        MockExternalHostTransport::new(Arc::clone(&host_state)),
        RecordingFallbackSink::new(fallback_state),
    );

    let fmt_44k = sample_format(44_100, 16, SampleBitDepth::Pcm16, 2);
    let snap = sink.configure_stream(&fmt_44k).expect("configure 44.1k");
    assert!(snap.external_host_connected);
    assert_eq!(
        snap.output_route,
        OutputRouteKind::ExternalHostRateAdapted {
            integer_divisor: false
        }
    );
    assert_eq!(snap.host_state, HostOperatingState::SoftLimitedMixing);
    let paused_host = sink.pause().expect("pause external host");
    assert!(paused_host.external_host_connected);
    assert!(host_state.lock().unwrap().paused);
    let resumed_host = sink.resume().expect("resume external host");
    assert!(resumed_host.external_host_connected);
    assert_eq!(
        resumed_host.stream_generation,
        paused_host.stream_generation
    );
    assert!(!host_state.lock().unwrap().paused);

    let mono_fmt = sample_format(48_000, 16, SampleBitDepth::Pcm16, 1);
    let mono_snap = sink
        .configure_stream(&mono_fmt)
        .expect("configure mono source");
    assert_eq!(
        mono_snap.authoritative_format.as_ref().map(|f| f.channels),
        Some(1)
    );
    assert_eq!(
        host_state.lock().unwrap().source_format.map(|f| f.channels),
        Some(2)
    );

    let mut platform_sink = new_platform_dual_mode_output();
    match platform_sink.configure_stream(&fmt_44k) {
        Ok(p_snap) => {
            assert_eq!(p_snap.authoritative_format.as_ref(), Some(&fmt_44k));
            platform_sink
                .write_all_samples(&[0_i32; 8])
                .expect("write platform default");
            platform_sink.pause().expect("pause platform default");
            platform_sink.flush().expect("flush platform default");
        }
        Err(OutputError::FallbackSink(_)) => {}
        Err(other) => panic!("unexpected configure_stream error: {other:?}"),
    }
}
