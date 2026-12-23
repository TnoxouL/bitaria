pub mod device;
pub mod error;
pub mod ring;
pub mod sink;
pub mod wire;

#[cfg(target_os = "linux")]
pub mod linux_alsa;
#[cfg(target_os = "macos")]
pub mod macos_coreaudio;
#[cfg(unix)]
pub mod unix_ipc;
#[cfg(windows)]
pub mod windows_ipc;
#[cfg(windows)]
pub mod windows_wasapi;

pub use bitaria_protocol::SignalPathSnapshot;
pub use device::{
    AudioBackendKind, AudioDeviceDescriptor, AudioDeviceEnumerator, EmptyDeviceEnumerator,
};
pub use error::OutputError;
#[cfg(target_os = "linux")]
pub use linux_alsa::{
    LinuxAlsaDeviceEnumerator, LinuxNativeSharedSink, LinuxOutputPreference, pack_i32_to_s16_le,
    pack_i32_to_s24_3le, pack_i32_to_s24_le,
};
#[cfg(target_os = "macos")]
pub use macos_coreaudio::{
    MacOsCoreAudioDeviceEnumerator, MacOsCoreAudioSink, MacOsOutputPreference,
};
pub use ring::{
    ConsumerLine, MetaLine, PcmReadOutcome, PcmRingConsumer, PcmRingProducer, ProducerLine,
    RING_HEADER_BYTES, RING_MAGIC, RING_VERSION, RingHeader, SharedPcmRing,
};
pub use sink::{
    AudioOutputSink, DisconnectedHostTransport, DualModeAudioOutput, ExternalHostTransport,
    FallbackSharedSink, SilentSharedFallbackSink,
};
#[cfg(unix)]
pub use unix_ipc::{
    DEFAULT_POSIX_SHM_NAME, DEFAULT_UNIX_CONTROL_SOCKET_NAME, PosixSharedRingHost,
    UnixExternalHostTransport, default_unix_control_socket_path,
};
#[cfg(windows)]
pub use windows_ipc::WindowsExternalHostTransport;
#[cfg(windows)]
pub use windows_wasapi::WindowsWasapiSharedFallbackSink;
pub use wire::{
    DEFAULT_CLIENT_NAME, DEFAULT_CONTROL_PIPE_NAME, DEFAULT_SHARED_RING_NAME,
    HOST_IPC_PROTOCOL_VERSION, HostControlErrorPayload, HostControlRequest, HostControlResponse,
    TRANSPORT_STEREO_CHANNELS, WireOperatingMode, WireSignalPathState, WireStreamFormat,
    decode_control_request_line, decode_control_response_line, encode_control_request_line,
    encode_control_response_line,
};

#[cfg(windows)]
pub type PlatformExternalHostTransport = WindowsExternalHostTransport;
#[cfg(unix)]
pub type PlatformExternalHostTransport = UnixExternalHostTransport;
#[cfg(not(any(windows, unix)))]
pub type PlatformExternalHostTransport = DisconnectedHostTransport;

#[cfg(windows)]
pub type PlatformFallbackSharedSink = WindowsWasapiSharedFallbackSink;
#[cfg(target_os = "linux")]
pub type PlatformFallbackSharedSink = LinuxNativeSharedSink;
#[cfg(target_os = "macos")]
pub type PlatformFallbackSharedSink = MacOsCoreAudioSink;
#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
pub type PlatformFallbackSharedSink = SilentSharedFallbackSink;

pub type PlatformDualModeAudioOutput =
    DualModeAudioOutput<PlatformExternalHostTransport, PlatformFallbackSharedSink>;

pub fn new_platform_dual_mode_output() -> PlatformDualModeAudioOutput {
    DualModeAudioOutput::new(
        PlatformExternalHostTransport::default(),
        PlatformFallbackSharedSink::default(),
    )
}
