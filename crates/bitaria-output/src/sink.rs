use std::time::{Duration, Instant};

use bitaria_protocol::{
    AudioQualityTier, AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind,
    SignalPathSnapshot, SourceOriginTag,
};

use crate::error::OutputError;
use crate::wire::{
    DEFAULT_CLIENT_NAME, HOST_IPC_PROTOCOL_VERSION, HostControlRequest, HostControlResponse,
    WireOperatingMode, WireSignalPathState, WireStreamFormat,
};

pub trait AudioOutputSink: Send {
    fn configure_stream(
        &mut self,
        format: &AuthoritativeStreamFormat,
    ) -> Result<SignalPathSnapshot, OutputError>;

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError>;

    fn write_all_samples(&mut self, samples: &[i32]) -> Result<(), OutputError> {
        let mut offset = 0;
        let mut zero_spins = 0usize;
        while offset < samples.len() {
            let written = self.write_samples(&samples[offset..])?;
            if written == 0 {
                zero_spins += 1;
                if zero_spins > 2_000 {
                    return Err(OutputError::BufferFullTimeout);
                }
                std::thread::sleep(Duration::from_millis(1));
            } else {
                offset += written;
                zero_spins = 0;
            }
        }
        Ok(())
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError>;

    fn flush(&mut self) -> Result<SignalPathSnapshot, OutputError>;

    fn refresh_signal_path(&mut self) -> SignalPathSnapshot;
}

pub trait ExternalHostTransport: Send {
    fn is_connected(&self) -> bool;
    fn connect(&mut self) -> Result<(), OutputError>;
    fn disconnect(&mut self);
    fn send_control(
        &mut self,
        request: &HostControlRequest,
    ) -> Result<HostControlResponse, OutputError>;
    fn reset_ring_generation(&mut self, format: WireStreamFormat) -> Result<u64, OutputError>;
    fn write_ring_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError>;
}

pub trait FallbackSharedSink: Send {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError>;
    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError>;
    fn pause(&mut self) -> Result<(), OutputError>;
    fn flush(&mut self) -> Result<(), OutputError>;
    fn hardware_sample_rate_hz(&self) -> Option<u32>;
}

#[derive(Debug, Default)]
pub struct DisconnectedHostTransport;

impl ExternalHostTransport for DisconnectedHostTransport {
    fn is_connected(&self) -> bool {
        false
    }

    fn connect(&mut self) -> Result<(), OutputError> {
        Err(OutputError::HostDisconnected(
            "external host transport is unavailable on this platform".into(),
        ))
    }

    fn disconnect(&mut self) {}

    fn send_control(
        &mut self,
        _request: &HostControlRequest,
    ) -> Result<HostControlResponse, OutputError> {
        Err(OutputError::HostDisconnected("not connected".into()))
    }

    fn reset_ring_generation(&mut self, _format: WireStreamFormat) -> Result<u64, OutputError> {
        Err(OutputError::HostDisconnected("not connected".into()))
    }

    fn write_ring_samples(&mut self, _samples: &[i32]) -> Result<usize, OutputError> {
        Err(OutputError::HostDisconnected("not connected".into()))
    }
}

#[derive(Debug, Default)]
pub struct SilentSharedFallbackSink {
    configured_rate_hz: Option<u32>,
}

impl FallbackSharedSink for SilentSharedFallbackSink {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError> {
        format.validate()?;
        self.configured_rate_hz = Some(format.sample_rate_hz);
        Ok(())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if self.configured_rate_hz.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        Ok(samples.len())
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        Ok(())
    }

    fn hardware_sample_rate_hz(&self) -> Option<u32> {
        self.configured_rate_hz
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ActiveOutputRoute {
    ExternalHost,
    FallbackShared,
}

pub struct DualModeAudioOutput<T, F> {
    transport: T,
    fallback: F,
    client_name: String,
    reconnect_interval: Duration,
    last_probe_instant: Option<Instant>,
    active_route: ActiveOutputRoute,
    fallback_configured: bool,
    current_format: Option<AuthoritativeStreamFormat>,
    last_host_state: Option<WireSignalPathState>,
    active_generation: u64,
    requested_quality: Option<AudioQualityTier>,
    source_origin: SourceOriginTag,
}

impl<T, F> DualModeAudioOutput<T, F>
where
    T: ExternalHostTransport,
    F: FallbackSharedSink,
{
    pub fn new(transport: T, fallback: F) -> Self {
        Self {
            transport,
            fallback,
            client_name: DEFAULT_CLIENT_NAME.to_string(),
            reconnect_interval: Duration::from_secs(2),
            last_probe_instant: None,
            active_route: ActiveOutputRoute::FallbackShared,
            fallback_configured: false,
            current_format: None,
            last_host_state: None,
            active_generation: 0,
            requested_quality: None,
            source_origin: SourceOriginTag::OfficialOriginal,
        }
    }

    pub fn with_client_name(mut self, client_name: impl Into<String>) -> Self {
        self.client_name = client_name.into();
        self
    }

    pub fn with_reconnect_interval(mut self, interval: Duration) -> Self {
        self.reconnect_interval = interval;
        self
    }

    pub fn set_reconnect_interval(&mut self, interval: Duration) {
        self.reconnect_interval = interval;
    }

    pub fn set_source_context(
        &mut self,
        requested_quality: Option<AudioQualityTier>,
        source_origin: SourceOriginTag,
    ) {
        self.requested_quality = requested_quality;
        self.source_origin = source_origin;
    }

    pub fn transport(&self) -> &T {
        &self.transport
    }

    pub fn transport_mut(&mut self) -> &mut T {
        &mut self.transport
    }

    pub fn fallback(&self) -> &F {
        &self.fallback
    }

    pub fn fallback_mut(&mut self) -> &mut F {
        &mut self.fallback
    }

    fn probe_due(&self) -> bool {
        match self.last_probe_instant {
            None => true,
            Some(prev) => prev.elapsed() >= self.reconnect_interval,
        }
    }

    fn connect_and_handshake(&mut self) -> Result<(), OutputError> {
        self.transport.connect()?;
        let hello = HostControlRequest::Hello {
            protocol_version: HOST_IPC_PROTOCOL_VERSION,
            client_name: self.client_name.clone(),
        };
        match self.transport.send_control(&hello) {
            Ok(HostControlResponse::Ack { protocol_version }) => {
                if protocol_version != HOST_IPC_PROTOCOL_VERSION {
                    self.transport.disconnect();
                    return Err(OutputError::UnsupportedProtocolVersion(protocol_version));
                }
                Ok(())
            }
            Ok(HostControlResponse::Error { error }) => {
                self.transport.disconnect();
                Err(OutputError::HostProtocolError {
                    code: error.code,
                    message: error.message,
                })
            }
            Ok(other) => {
                self.transport.disconnect();
                Err(OutputError::UnexpectedHostResponse(format!("{other:?}")))
            }
            Err(err) => {
                self.transport.disconnect();
                Err(err)
            }
        }
    }

    fn query_host_signal_path(&mut self) -> Result<WireSignalPathState, OutputError> {
        match self
            .transport
            .send_control(&HostControlRequest::GetSignalPath)
        {
            Ok(HostControlResponse::SignalPath { state }) => Ok(state),
            Ok(HostControlResponse::Error { error }) => Err(OutputError::HostProtocolError {
                code: error.code,
                message: error.message,
            }),
            Ok(other) => Err(OutputError::UnexpectedHostResponse(format!("{other:?}"))),
            Err(err) => {
                self.transport.disconnect();
                Err(err)
            }
        }
    }

    fn expect_signal_path_response(
        &mut self,
        response: HostControlResponse,
    ) -> Result<WireSignalPathState, OutputError> {
        match response {
            HostControlResponse::SignalPath { state } => Ok(state),
            HostControlResponse::Ack { .. } => self.query_host_signal_path(),
            HostControlResponse::Error { error } => Err(OutputError::HostProtocolError {
                code: error.code,
                message: error.message,
            }),
        }
    }

    fn try_configure_external_host(
        &mut self,
        format: &AuthoritativeStreamFormat,
    ) -> Result<Option<WireSignalPathState>, OutputError> {
        self.last_probe_instant = Some(Instant::now());

        if !self.transport.is_connected() {
            if self.connect_and_handshake().is_err() {
                return Ok(None);
            }
            match self.query_host_signal_path() {
                Ok(initial_state) => {
                    if initial_state.operating_mode == WireOperatingMode::GamingBypass {
                        self.last_host_state = Some(initial_state);
                        return Ok(None);
                    }
                }
                Err(_) => {
                    self.transport.disconnect();
                    return Ok(None);
                }
            }
        } else if self.active_route == ActiveOutputRoute::FallbackShared {
            let state = match self.query_host_signal_path() {
                Ok(s) => s,
                Err(_) => {
                    if self.connect_and_handshake().is_err() {
                        return Ok(None);
                    }
                    match self.query_host_signal_path() {
                        Ok(s) => s,
                        Err(_) => {
                            self.transport.disconnect();
                            return Ok(None);
                        }
                    }
                }
            };
            if state.operating_mode == WireOperatingMode::GamingBypass {
                self.last_host_state = Some(state);
                return Ok(None);
            }
        }

        let wire_format = WireStreamFormat::from_authoritative(format);
        let generation = match self.transport.reset_ring_generation(wire_format) {
            Ok(next_gen) => next_gen,
            Err(_) => {
                self.transport.disconnect();
                return Ok(None);
            }
        };

        let request = HostControlRequest::ConfigureStream {
            format: wire_format,
            generation,
        };
        let response = match self.transport.send_control(&request) {
            Ok(resp) => resp,
            Err(_) => {
                self.transport.disconnect();
                return Ok(None);
            }
        };
        let state = match self.expect_signal_path_response(response) {
            Ok(s) => s,
            Err(_) => {
                self.transport.disconnect();
                return Ok(None);
            }
        };

        if state.operating_mode == WireOperatingMode::GamingBypass {
            self.last_host_state = Some(state);
            return Ok(None);
        }

        if self.fallback_configured {
            let _ = self.fallback.flush();
            let _ = self.fallback.pause();
            self.fallback_configured = false;
        }

        self.active_route = ActiveOutputRoute::ExternalHost;
        self.active_generation = if state.generation != 0 {
            state.generation
        } else {
            generation
        };
        self.last_host_state = Some(state.clone());
        Ok(Some(state))
    }

    fn activate_fallback(&mut self, bump_generation: bool) -> Result<(), OutputError> {
        self.active_route = ActiveOutputRoute::FallbackShared;
        self.last_host_state = None;
        self.last_probe_instant = Some(Instant::now());
        if bump_generation || self.active_generation == 0 {
            self.active_generation = self.active_generation.wrapping_add(1).max(1);
        }
        if let Some(ref fmt) = self.current_format
            && !self.fallback_configured
        {
            self.fallback.configure_stream(fmt)?;
            self.fallback_configured = true;
        }
        Ok(())
    }

    fn try_promote_if_due(&mut self) {
        if self.active_route != ActiveOutputRoute::FallbackShared || !self.probe_due() {
            return;
        }
        self.last_probe_instant = Some(Instant::now());

        if let Some(format) = self.current_format.clone() {
            let _ = self.try_configure_external_host(&format);
            return;
        }

        if !self.transport.is_connected() && self.connect_and_handshake().is_err() {
            return;
        }
        match self.query_host_signal_path() {
            Ok(state) if state.operating_mode != WireOperatingMode::GamingBypass => {
                self.active_route = ActiveOutputRoute::ExternalHost;
                if state.generation != 0 {
                    self.active_generation = state.generation;
                }
                self.last_host_state = Some(state);
            }
            Ok(state) => {
                self.last_host_state = Some(state);
            }
            Err(_) => {
                self.transport.disconnect();
            }
        }
    }

    fn build_host_snapshot(&self, state: &WireSignalPathState) -> SignalPathSnapshot {
        let output_route = match self.current_format.as_ref() {
            Some(fmt) => {
                if state.hardware_sample_rate_hz == fmt.sample_rate_hz {
                    OutputRouteKind::ExternalHostBitPerfect
                } else {
                    OutputRouteKind::ExternalHostRateAdapted {
                        integer_divisor: state.integer_downsampled,
                    }
                }
            }
            None => match state.source_format {
                Some(sf) if sf.sample_rate_hz != state.hardware_sample_rate_hz => {
                    OutputRouteKind::ExternalHostRateAdapted {
                        integer_divisor: state.integer_downsampled,
                    }
                }
                _ => OutputRouteKind::ExternalHostBitPerfect,
            },
        };

        SignalPathSnapshot {
            requested_quality: self.requested_quality,
            source_origin: self.source_origin,
            authoritative_format: self.current_format.clone(),
            hardware_sample_rate_hz: Some(state.hardware_sample_rate_hz),
            output_route,
            host_state: state.operating_mode.to_host_operating_state(),
            external_host_connected: true,
            stream_generation: self.active_generation,
        }
    }

    fn build_fallback_snapshot(&self) -> SignalPathSnapshot {
        SignalPathSnapshot {
            requested_quality: self.requested_quality,
            source_origin: self.source_origin,
            authoritative_format: self.current_format.clone(),
            hardware_sample_rate_hz: self.fallback.hardware_sample_rate_hz(),
            output_route: OutputRouteKind::WindowsSharedFallback,
            host_state: HostOperatingState::OfflineSharedFallback,
            external_host_connected: false,
            stream_generation: self.active_generation,
        }
    }
}

impl<T, F> AudioOutputSink for DualModeAudioOutput<T, F>
where
    T: ExternalHostTransport,
    F: FallbackSharedSink,
{
    fn configure_stream(
        &mut self,
        format: &AuthoritativeStreamFormat,
    ) -> Result<SignalPathSnapshot, OutputError> {
        format.validate()?;
        self.current_format = Some(format.clone());

        if let Some(host_state) = self.try_configure_external_host(format)? {
            return Ok(self.build_host_snapshot(&host_state));
        }

        self.fallback.configure_stream(format)?;
        self.fallback_configured = true;
        self.active_route = ActiveOutputRoute::FallbackShared;
        self.last_host_state = None;
        self.last_probe_instant = Some(Instant::now());
        self.active_generation = self.active_generation.wrapping_add(1).max(1);
        Ok(self.build_fallback_snapshot())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if self.current_format.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }

        if self.active_route == ActiveOutputRoute::FallbackShared {
            self.try_promote_if_due();
        } else if self.probe_due() {
            self.last_probe_instant = Some(Instant::now());
            match self.query_host_signal_path() {
                Ok(state) if state.operating_mode == WireOperatingMode::GamingBypass => {
                    self.activate_fallback(false)?;
                }
                Ok(state) => {
                    self.last_host_state = Some(state);
                }
                Err(_) => {
                    self.transport.disconnect();
                    self.activate_fallback(false)?;
                }
            }
        }

        if self.active_route == ActiveOutputRoute::ExternalHost {
            match self.transport.write_ring_samples(samples) {
                Ok(written) => return Ok(written),
                Err(_) => {
                    self.transport.disconnect();
                    self.activate_fallback(false)?;
                }
            }
        }

        if !self.fallback_configured
            && let Some(ref fmt) = self.current_format
        {
            self.fallback.configure_stream(fmt)?;
            self.fallback_configured = true;
        }
        self.fallback.write_samples(samples)
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        if self.active_route == ActiveOutputRoute::ExternalHost {
            match self.transport.send_control(&HostControlRequest::Pause) {
                Ok(resp) => match self.expect_signal_path_response(resp) {
                    Ok(state) if state.operating_mode != WireOperatingMode::GamingBypass => {
                        self.last_host_state = Some(state.clone());
                        return Ok(self.build_host_snapshot(&state));
                    }
                    Ok(_) => {
                        self.activate_fallback(false)?;
                    }
                    Err(_) => {
                        self.transport.disconnect();
                        self.activate_fallback(false)?;
                    }
                },
                Err(_) => {
                    self.transport.disconnect();
                    self.activate_fallback(false)?;
                }
            }
        }

        if self.fallback_configured {
            self.fallback.pause()?;
        }
        Ok(self.build_fallback_snapshot())
    }

    fn flush(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        if self.active_route == ActiveOutputRoute::ExternalHost {
            let wire_format = self
                .current_format
                .as_ref()
                .map(WireStreamFormat::from_authoritative);
            if let Some(wf) = wire_format {
                match self.transport.reset_ring_generation(wf) {
                    Ok(next_gen) => {
                        let req = HostControlRequest::Flush {
                            generation: next_gen,
                        };
                        match self.transport.send_control(&req) {
                            Ok(resp) => match self.expect_signal_path_response(resp) {
                                Ok(state)
                                    if state.operating_mode != WireOperatingMode::GamingBypass =>
                                {
                                    self.active_generation = if state.generation != 0 {
                                        state.generation
                                    } else {
                                        next_gen
                                    };
                                    self.last_host_state = Some(state.clone());
                                    return Ok(self.build_host_snapshot(&state));
                                }
                                Ok(_) => {
                                    self.activate_fallback(true)?;
                                }
                                Err(_) => {
                                    self.transport.disconnect();
                                    self.activate_fallback(true)?;
                                }
                            },
                            Err(_) => {
                                self.transport.disconnect();
                                self.activate_fallback(true)?;
                            }
                        }
                    }
                    Err(_) => {
                        self.transport.disconnect();
                        self.activate_fallback(true)?;
                    }
                }
            }
        } else {
            self.active_generation = self.active_generation.wrapping_add(1).max(1);
        }

        if self.fallback_configured {
            self.fallback.flush()?;
        }
        Ok(self.build_fallback_snapshot())
    }

    fn refresh_signal_path(&mut self) -> SignalPathSnapshot {
        if self.active_route == ActiveOutputRoute::ExternalHost {
            self.last_probe_instant = Some(Instant::now());
            match self.query_host_signal_path() {
                Ok(state) if state.operating_mode != WireOperatingMode::GamingBypass => {
                    if state.generation != 0 {
                        self.active_generation = state.generation;
                    }
                    let snap = self.build_host_snapshot(&state);
                    self.last_host_state = Some(state);
                    return snap;
                }
                Ok(_) => {
                    let _ = self.activate_fallback(false);
                    return self.build_fallback_snapshot();
                }
                Err(_) => {
                    self.transport.disconnect();
                    let _ = self.activate_fallback(false);
                    return self.build_fallback_snapshot();
                }
            }
        }

        self.try_promote_if_due();
        if self.active_route == ActiveOutputRoute::ExternalHost
            && let Some(ref state) = self.last_host_state
        {
            return self.build_host_snapshot(state);
        }
        self.build_fallback_snapshot()
    }
}
