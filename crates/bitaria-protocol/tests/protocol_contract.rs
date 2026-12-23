use bitaria_protocol::{
    AudioQualityTier, AuthoritativeStreamFormat, ContractValidationError, HostOperatingState,
    JsonRpcErrorCode, JsonRpcRequest, JsonRpcResponse, OutputRouteKind, PlayMode, PlayableItem,
    PlaybackPhase, PlaybackProgressSnapshot, PlaylistSummary, QrPollState, SampleBitDepth,
    SignalPathSnapshot, SourceOriginTag, TrackSummary, decode_request_line, decode_response_line,
    encode_request_line, encode_response_line,
};
use serde_json::json;

#[test]
fn validates_authoritative_stream_format_and_rejects_excluded_ai_tiers() {
    let valid = AuthoritativeStreamFormat {
        sample_rate_hz: 192_000,
        valid_bits: 24,
        bit_depth: SampleBitDepth::from_valid_bits(24),
        channels: 2,
        codec_name: "flac".to_string(),
        duration_ms: Some(245_120),
    };
    assert_eq!(valid.bit_depth, SampleBitDepth::Pcm24);
    assert!(valid.validate().is_ok());

    let zero_rate = AuthoritativeStreamFormat {
        sample_rate_hz: 0,
        ..valid.clone()
    };
    assert_eq!(
        zero_rate.validate(),
        Err(ContractValidationError::InvalidSampleRate(0))
    );

    let bad_bits = AuthoritativeStreamFormat {
        valid_bits: 40,
        ..valid.clone()
    };
    assert_eq!(
        bad_bits.validate(),
        Err(ContractValidationError::InvalidValidBits(40))
    );

    let zero_bits = AuthoritativeStreamFormat {
        valid_bits: 0,
        ..valid.clone()
    };
    assert_eq!(
        zero_bits.validate(),
        Err(ContractValidationError::InvalidValidBits(0))
    );

    let zero_channels = AuthoritativeStreamFormat {
        channels: 0,
        ..valid.clone()
    };
    assert_eq!(
        zero_channels.validate(),
        Err(ContractValidationError::InvalidChannels(0))
    );

    let mismatched_container = AuthoritativeStreamFormat {
        valid_bits: 24,
        bit_depth: SampleBitDepth::Pcm16,
        ..valid
    };
    assert_eq!(
        mismatched_container.validate(),
        Err(ContractValidationError::ValidBitsExceedContainer {
            valid_bits: 24,
            container_bits: 16,
        })
    );

    for tier in [
        "standard", "higher", "exhigh", "lossless", "hires", "jyeffect", "sky", "vivid", "dolby",
        "jymaster",
    ] {
        let parsed = AudioQualityTier::parse_wire(tier).expect("supported quality tier");
        assert_eq!(parsed.as_wire_str(), tier);
    }

    for invalid in ["", "unknown_tier", "spatial_fake"] {
        assert!(matches!(
            AudioQualityTier::parse_wire(invalid),
            Err(ContractValidationError::UnsupportedQualityTier(_))
        ));
    }
}

#[test]
fn round_trips_jsonrpc_lines_and_domain_snapshots() {
    let req = JsonRpcRequest::new(
        42,
        "track.resolve_stream",
        json!({"id": "186016", "level": "hires", "allow_unblock": false}),
    );
    let wire_req = encode_request_line(&req).expect("request should encode");
    assert!(wire_req.ends_with('\n'));
    let decoded_req = decode_request_line(&wire_req).expect("request should decode");
    assert_eq!(decoded_req, req);

    let err_resp = JsonRpcResponse::err(42, JsonRpcErrorCode::RateLimited, "risk control -462");
    let wire_err = encode_response_line(&err_resp).expect("error response should encode");
    let decoded_err = decode_response_line(&wire_err).expect("error response should decode");
    assert_eq!(
        decoded_err
            .error
            .as_ref()
            .and_then(|e| JsonRpcErrorCode::from_code(e.code)),
        Some(JsonRpcErrorCode::RateLimited)
    );

    assert!(decode_request_line("   ").is_err());
    assert!(decode_request_line(r#"{"jsonrpc":"1.0","id":1,"method":"ping"}"#).is_err());
    assert!(decode_response_line(r#"{"jsonrpc":"2.0","id":1}"#).is_err());

    let ok_null = JsonRpcResponse::ok(99, serde_json::Value::Null);
    let wire_null = encode_response_line(&ok_null).expect("null ok response should encode");
    let decoded_null = decode_response_line(&wire_null).expect("null ok response should decode");
    assert_eq!(decoded_null.result, Some(serde_json::Value::Null));
    assert!(decoded_null.error.is_none());

    let go_nil_slices = r#"{"tracks":null,"playlists":null,"total":0,"has_more":false}"#;
    let page: bitaria_protocol::SearchPage =
        serde_json::from_str(go_nil_slices).expect("Go nil slices must decode to empty Vec");
    assert!(page.tracks.is_empty());
    assert!(page.playlists.is_empty());

    let go_stream = concat!(
        r#"{"url":"https://m8.music.126.net/a.flac","headers":null,"#,
        r#""container_hint":"flac","declared_bitrate_bps":999000,"#,
        r#""size_bytes":31457280,"expires_at_unix_ms":1900000000000,"#,
        r#""origin_tag":{"kind":"free_trial_preview","start_ms":0,"end_ms":30000}}"#,
    );
    let stream: bitaria_protocol::ResolvedAudioStream =
        serde_json::from_str(go_stream).expect("Go ResolvedAudioStream wire must decode in Rust");
    assert!(stream.headers.is_empty());
    assert_eq!(
        stream.origin_tag,
        SourceOriginTag::FreeTrialPreview {
            start_ms: 0,
            end_ms: 30_000,
        }
    );

    let qr = QrPollState::Authorized {
        cookie_snapshot: "MUSIC_U=abc; __csrf=def".to_string(),
    };
    let qr_json = serde_json::to_string(&qr).expect("qr poll serialize");
    assert_eq!(
        serde_json::from_str::<QrPollState>(&qr_json).expect("qr poll deserialize"),
        qr
    );

    let progress = PlaybackProgressSnapshot {
        phase: PlaybackPhase::Playing,
        current_item: Some(PlayableItem::ProviderTrack {
            track: TrackSummary {
                id: "186016".to_string(),
                provider_id: "netease".to_string(),
                title: "晴天".to_string(),
                artists: vec!["周杰伦".to_string()],
                artist_ids: vec!["6452".to_string()],
                album: "叶惠美".to_string(),
                album_id: Some("18905".to_string()),
                cover_url: None,
                duration_ms: Some(269_000),
                is_cloud: false,
                is_podcast: false,
                requires_vip: false,
            },
        }),
        position_ms: 12_400,
        duration_ms: Some(269_000),
        buffered_ms: Some(90_000),
        queue_index: Some(0),
        queue_len: 3,
        signal_path: SignalPathSnapshot {
            requested_quality: Some(AudioQualityTier::Jymaster),
            source_origin: SourceOriginTag::OfficialOriginal,
            authoritative_format: Some(AuthoritativeStreamFormat {
                sample_rate_hz: 384_000,
                valid_bits: 24,
                bit_depth: SampleBitDepth::Pcm24,
                channels: 2,
                codec_name: "flac".to_string(),
                duration_ms: Some(269_000),
            }),
            hardware_sample_rate_hz: Some(192_000),
            output_route: OutputRouteKind::ExternalHostRateAdapted {
                integer_divisor: true,
            },
            host_state: HostOperatingState::SilentBypassBitPerfect,
            external_host_connected: true,
            stream_generation: 7,
            ..Default::default()
        },
    };
    let encoded = serde_json::to_string(&progress).expect("progress serialize");
    let round_trip: PlaybackProgressSnapshot =
        serde_json::from_str(&encoded).expect("progress deserialize");
    assert_eq!(round_trip, progress);
}

#[test]
fn play_mode_and_playlist_summary_compat_contracts() {
    assert_eq!(PlayMode::default(), PlayMode::Sequential);
    for (mode, wire) in [
        (PlayMode::Sequential, "\"sequential\""),
        (PlayMode::RepeatAll, "\"repeat_all\""),
        (PlayMode::RepeatOne, "\"repeat_one\""),
        (PlayMode::Shuffle, "\"shuffle\""),
    ] {
        let encoded = serde_json::to_string(&mode).expect("play mode serialize");
        assert_eq!(encoded, wire);
        let decoded: PlayMode = serde_json::from_str(&encoded).expect("play mode deserialize");
        assert_eq!(decoded, mode);
    }

    let legacy_json =
        r#"{"id":"101","title":"Legacy","cover_url":null,"track_count":12,"creator_name":"User"}"#;
    let legacy: PlaylistSummary =
        serde_json::from_str(legacy_json).expect("legacy PlaylistSummary deserialize");
    assert_eq!(legacy.description, None);
    assert_eq!(legacy.creator_id, None);

    let full_json = concat!(
        r#"{"id":"202","title":"Curated","cover_url":"https://img.example/a.jpg","#,
        r#""track_count":8,"creator_name":"Alice","description":"Hi-Res Mix","creator_id":9988}"#,
    );
    let full: PlaylistSummary =
        serde_json::from_str(full_json).expect("full PlaylistSummary deserialize");
    assert_eq!(full.description.as_deref(), Some("Hi-Res Mix"));
    assert_eq!(full.creator_id, Some(9988));
}
