#[cfg(target_os = "linux")]
mod linux_tests {
    use bitaria_output::{
        AudioDeviceEnumerator, FallbackSharedSink, LinuxAlsaDeviceEnumerator,
        LinuxNativeSharedSink, LinuxOutputPreference, pack_i32_to_s16_le, pack_i32_to_s24_3le,
        pack_i32_to_s24_le,
    };
    use bitaria_protocol::{AuthoritativeStreamFormat, SampleBitDepth};

    #[test]
    fn lossless_pcm_packers_preserve_msb_aligned_samples() {
        let samples = [0x1234_5600_i32, -0x0100_0000_i32, 0_i32, i32::MAX];

        let mut s24_3le = Vec::new();
        pack_i32_to_s24_3le(&samples, &mut s24_3le);
        assert_eq!(s24_3le.len(), samples.len() * 3);
        assert_eq!(&s24_3le[0..3], &[0x56, 0x34, 0x12]);
        assert_eq!(&s24_3le[6..9], &[0x00, 0x00, 0x00]);
        assert_eq!(&s24_3le[9..12], &[0xFF, 0xFF, 0x7F]);

        let mut s24_le = Vec::new();
        pack_i32_to_s24_le(&samples, &mut s24_le);
        assert_eq!(s24_le[0], 0x0012_3456);
        assert_eq!(s24_le[1], -0x0001_0000);
        assert_eq!(s24_le[2], 0);

        let mut s16_le = Vec::new();
        pack_i32_to_s16_le(&samples, &mut s16_le);
        assert_eq!(s16_le, vec![0x1234_i16, -0x0100_i16, 0, i16::MAX]);
    }

    #[test]
    fn linux_device_enumerator_lists_pipewire_and_default_safely() {
        let enumerator = LinuxAlsaDeviceEnumerator;
        let devices = enumerator
            .list_output_devices()
            .expect("ALSA enumerator should not panic");
        assert!(devices.iter().any(|d| d.id == "pipewire"));
        assert!(devices.iter().any(|d| d.id == "default"));
    }

    #[test]
    fn linux_exclusive_failure_records_reason_and_falls_back_gracefully() {
        let mut sink = LinuxNativeSharedSink::new(LinuxOutputPreference::AlsaHardwareExclusive {
            device_name: "hw:99,99".to_string(),
        });
        let fmt = AuthoritativeStreamFormat {
            sample_rate_hz: 96_000,
            valid_bits: 24,
            bit_depth: SampleBitDepth::Pcm24,
            channels: 2,
            codec_name: "flac".to_string(),
            duration_ms: Some(120_000),
        };
        sink.configure_stream(&fmt)
            .expect("exclusive failure should fall back without aborting playback");
        assert!(sink.last_fallback_reason().is_some());
        assert!(sink.hardware_sample_rate_hz().is_some());
        sink.write_samples(&[0_i32; 8])
            .expect("write after fallback");
        sink.pause().expect("pause after fallback");
        sink.flush().expect("flush after fallback");
    }
}
