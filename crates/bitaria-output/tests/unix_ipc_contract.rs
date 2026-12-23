use bitaria_output::{AudioDeviceEnumerator, EmptyDeviceEnumerator};

#[test]
fn empty_device_enumerator_returns_empty_list() {
    let enumerator = EmptyDeviceEnumerator;
    let devices = enumerator
        .list_output_devices()
        .expect("empty enumerator should succeed");
    assert!(devices.is_empty());
}

#[cfg(unix)]
#[test]
fn unix_posix_ipc_loopback_transfers_samples_and_recovers_after_disconnect() {
    use std::io::{BufRead, BufReader, Write};
    use std::os::unix::net::UnixListener;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;

    use bitaria_output::{
        AudioOutputSink, DualModeAudioOutput, HostControlRequest, HostControlResponse,
        PosixSharedRingHost, SilentSharedFallbackSink, UnixExternalHostTransport,
        WireOperatingMode, WireSignalPathState, WireStreamFormat, decode_control_request_line,
        encode_control_response_line,
    };
    use bitaria_protocol::{
        AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind, SampleBitDepth,
    };

    let pid = std::process::id();
    let shm_name = format!("/bitaria-test-ring-{pid}");
    let sock_path = std::env::temp_dir().join(format!("bitaria-test-ctrl-{pid}.sock"));
    let _ = std::fs::remove_file(&sock_path);

    let initial_fmt = WireStreamFormat {
        sample_rate_hz: 96_000,
        bit_depth: SampleBitDepth::Pcm24,
        channels: 2,
    };
    let ring_host =
        PosixSharedRingHost::create(&shm_name, 1024, initial_fmt).expect("create POSIX shm ring");
    let mut consumer = ring_host.ring().consumer();

    let stop_flag = Arc::new(AtomicBool::new(false));
    let drop_first_conn = Arc::new(AtomicBool::new(false));
    let listener = UnixListener::bind(&sock_path).expect("bind test unix socket");
    listener
        .set_nonblocking(true)
        .expect("set listener nonblocking");

    let stop_server = Arc::clone(&stop_flag);
    let drop_conn_server = Arc::clone(&drop_first_conn);
    let server_handle = thread::spawn(move || {
        let mut current_gen = 1_u64;
        let mut current_fmt = initial_fmt;
        let mut session_idx = 0_u32;

        while !stop_server.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    session_idx += 1;
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
                    let mut writer = stream.try_clone().expect("clone stream");
                    let mut reader = BufReader::new(stream);
                    let mut line = String::new();

                    while !stop_server.load(Ordering::Acquire) {
                        if session_idx == 1 && drop_conn_server.load(Ordering::Acquire) {
                            break;
                        }
                        line.clear();
                        match reader.read_line(&mut line) {
                            Ok(0) => break,
                            Ok(_) => {
                                let req = decode_control_request_line(&line).expect("decode req");
                                let resp = match req {
                                    HostControlRequest::Hello {
                                        protocol_version, ..
                                    } => HostControlResponse::Ack { protocol_version },
                                    HostControlRequest::ConfigureStream { format, generation } => {
                                        current_fmt = format;
                                        current_gen = generation;
                                        HostControlResponse::SignalPath {
                                            state: WireSignalPathState {
                                                source_format: Some(current_fmt),
                                                hardware_sample_rate_hz: current_fmt.sample_rate_hz,
                                                integer_downsampled: false,
                                                operating_mode:
                                                    WireOperatingMode::SilentBypassBitPerfect,
                                                client_connected: true,
                                                generation: current_gen,
                                            },
                                        }
                                    }
                                    HostControlRequest::Flush { generation } => {
                                        current_gen = generation;
                                        HostControlResponse::SignalPath {
                                            state: WireSignalPathState {
                                                source_format: Some(current_fmt),
                                                hardware_sample_rate_hz: current_fmt.sample_rate_hz,
                                                integer_downsampled: false,
                                                operating_mode:
                                                    WireOperatingMode::SilentBypassBitPerfect,
                                                client_connected: true,
                                                generation: current_gen,
                                            },
                                        }
                                    }
                                    HostControlRequest::Pause => {
                                        if session_idx == 1
                                            && drop_conn_server.load(Ordering::Acquire)
                                        {
                                            break;
                                        }
                                        HostControlResponse::SignalPath {
                                            state: WireSignalPathState {
                                                source_format: Some(current_fmt),
                                                hardware_sample_rate_hz: current_fmt.sample_rate_hz,
                                                integer_downsampled: false,
                                                operating_mode:
                                                    WireOperatingMode::SilentBypassBitPerfect,
                                                client_connected: true,
                                                generation: current_gen,
                                            },
                                        }
                                    }
                                    HostControlRequest::GetSignalPath => {
                                        HostControlResponse::SignalPath {
                                            state: WireSignalPathState {
                                                source_format: Some(current_fmt),
                                                hardware_sample_rate_hz: current_fmt.sample_rate_hz,
                                                integer_downsampled: false,
                                                operating_mode:
                                                    WireOperatingMode::SilentBypassBitPerfect,
                                                client_connected: true,
                                                generation: current_gen,
                                            },
                                        }
                                    }
                                };
                                let encoded =
                                    encode_control_response_line(&resp).expect("encode resp");
                                if writer.write_all(encoded.as_bytes()).is_err() {
                                    break;
                                }
                            }
                            Err(err)
                                if matches!(
                                    err.kind(),
                                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                                ) =>
                            {
                                continue;
                            }
                            Err(_) => break,
                        }
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(_) => break,
            }
        }
    });

    let transport = UnixExternalHostTransport::new(&sock_path, &shm_name);
    let mut sink = DualModeAudioOutput::new(transport, SilentSharedFallbackSink::default())
        .with_reconnect_interval(Duration::from_millis(10));

    let fmt_96k = AuthoritativeStreamFormat {
        sample_rate_hz: 96_000,
        valid_bits: 24,
        bit_depth: SampleBitDepth::Pcm24,
        channels: 2,
        codec_name: "flac".to_string(),
        duration_ms: Some(180_000),
    };
    let snap = sink
        .configure_stream(&fmt_96k)
        .expect("configure unix IPC stream");
    assert!(snap.external_host_connected);
    assert_eq!(snap.output_route, OutputRouteKind::ExternalHostBitPerfect);
    assert_eq!(snap.hardware_sample_rate_hz, Some(96_000));

    let payload = [101_i32, -202, 303, -404, 505, -606, 707, -808];
    sink.write_all_samples(&payload)
        .expect("write PCM over POSIX shm");
    let mut read_buf = [0_i32; 8];
    let outcome = consumer
        .read_samples(&mut read_buf)
        .expect("read PCM from POSIX shm");
    assert_eq!(outcome.samples_read, payload.len());
    assert_eq!(read_buf, payload);

    drop_first_conn.store(true, Ordering::Release);
    thread::sleep(Duration::from_millis(30));
    let paused = sink.pause().expect("pause triggers disconnect fallback");
    assert!(!paused.external_host_connected);
    assert_eq!(paused.host_state, HostOperatingState::OfflineSharedFallback);

    thread::sleep(Duration::from_millis(30));
    let resumed = sink.resume().expect("resume promotes back to unix IPC");
    assert!(resumed.external_host_connected);
    assert_eq!(
        resumed.output_route,
        OutputRouteKind::ExternalHostBitPerfect
    );

    stop_flag.store(true, Ordering::Release);
    let _ = server_handle.join();
    let _ = std::fs::remove_file(&sock_path);
}
