use std::path::PathBuf;

use bitaria_protocol::{JsonRpcErrorCode, JsonRpcFrameError};
use serde_json::Value;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProviderHostError {
    #[error("invalid provider id: {0}")]
    InvalidProviderId(String),
    #[error("credential vault I/O failed at {path}: {source}")]
    VaultIo {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("corrupted credential file at {path}: {reason}")]
    CorruptedCredential { path: PathBuf, reason: String },
    #[error("Windows DPAPI {operation} failed: {detail}")]
    DpapiFailure {
        operation: &'static str,
        detail: String,
    },
    #[error("system keyring {operation} unavailable: {detail}")]
    KeyringUnavailable {
        operation: &'static str,
        detail: String,
    },
    #[error("failed to spawn provider process {program}: {source}")]
    SpawnFailed {
        program: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("provider process exited or broke pipe ({detail}); stderr: {recent_stderr}")]
    ProcessExited {
        detail: String,
        recent_stderr: String,
    },
    #[error("JSON-RPC request {method} (id={id}) timed out after {timeout_ms}ms")]
    RequestTimeout {
        method: String,
        id: u64,
        timeout_ms: u64,
    },
    #[error("JSON-RPC frame error: {0}")]
    Frame(#[from] JsonRpcFrameError),
    #[error("failed to serialize JSON-RPC params: {0}")]
    PayloadSerialize(#[source] serde_json::Error),
    #[error("failed to deserialize JSON-RPC result for {method}: {source}")]
    PayloadDeserialize {
        method: String,
        #[source]
        source: serde_json::Error,
    },
    #[error("remote JSON-RPC error on {method} (code {code}): {message}")]
    RemoteRpc {
        method: String,
        code: i32,
        known_code: Option<JsonRpcErrorCode>,
        message: String,
        data: Option<Value>,
    },
    #[error("provider protocol version mismatch: expected {expected}, got {actual}")]
    ProtocolVersionMismatch { expected: u32, actual: u32 },
    #[error("provider id mismatch: expected {expected}, got {actual}")]
    ProviderIdMismatch { expected: String, actual: String },
    #[error("provider host has been shut down")]
    HostShutDown,
    #[error("audio source provider not registered: {0}")]
    ProviderNotFound(String),
    #[error("provider {provider_id} does not support capability: {capability}")]
    UnsupportedCapability {
        provider_id: String,
        capability: &'static str,
    },
}

impl ProviderHostError {
    pub fn is_transport_broken(&self) -> bool {
        matches!(self, Self::ProcessExited { .. })
    }
}
