use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use thiserror::Error;

fn deserialize_present_value<'de, D>(deserializer: D) -> Result<Option<Value>, D::Error>
where
    D: Deserializer<'de>,
{
    Value::deserialize(deserializer).map(Some)
}

pub const JSONRPC_VERSION: &str = "2.0";
pub const PROVIDER_PROTOCOL_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JsonRpcErrorCode {
    ParseError,
    InvalidRequest,
    MethodNotFound,
    InvalidParams,
    InternalError,
    NeedLogin,
    RateLimited,
    UpstreamInvalidResponse,
    UnsupportedQualityTier,
    StreamUnavailable,
}

impl JsonRpcErrorCode {
    pub fn code(self) -> i32 {
        match self {
            Self::ParseError => -32700,
            Self::InvalidRequest => -32600,
            Self::MethodNotFound => -32601,
            Self::InvalidParams => -32602,
            Self::InternalError => -32603,
            Self::NeedLogin => -32001,
            Self::RateLimited => -32002,
            Self::UpstreamInvalidResponse => -32003,
            Self::UnsupportedQualityTier => -32004,
            Self::StreamUnavailable => -32005,
        }
    }

    pub fn from_code(code: i32) -> Option<Self> {
        match code {
            -32700 => Some(Self::ParseError),
            -32600 => Some(Self::InvalidRequest),
            -32601 => Some(Self::MethodNotFound),
            -32602 => Some(Self::InvalidParams),
            -32603 => Some(Self::InternalError),
            -32001 => Some(Self::NeedLogin),
            -32002 => Some(Self::RateLimited),
            -32003 => Some(Self::UpstreamInvalidResponse),
            -32004 => Some(Self::UnsupportedQualityTier),
            -32005 => Some(Self::StreamUnavailable),
            _ => None,
        }
    }
}

#[derive(Debug, Error)]
pub enum JsonRpcFrameError {
    #[error("empty JSON-RPC line")]
    EmptyFrame,
    #[error("unsupported JSON-RPC version: {0}")]
    UnsupportedVersion(String),
    #[error("method name cannot be empty")]
    EmptyMethod,
    #[error("malformed response: must carry either result or error")]
    AmbiguousResponseOutcome,
    #[error("JSON serialization failed: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    pub id: u64,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

impl JsonRpcRequest {
    pub fn new(id: u64, method: impl Into<String>, params: Value) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id,
            method: method.into(),
            params,
        }
    }

    pub fn validate(&self) -> Result<(), JsonRpcFrameError> {
        if self.jsonrpc != JSONRPC_VERSION {
            return Err(JsonRpcFrameError::UnsupportedVersion(self.jsonrpc.clone()));
        }
        if self.method.trim().is_empty() {
            return Err(JsonRpcFrameError::EmptyMethod);
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JsonRpcErrorPayload {
    pub code: i32,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: String,
    pub id: u64,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_present_value"
    )]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcErrorPayload>,
}

impl JsonRpcResponse {
    pub fn ok(id: u64, result: Value) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id,
            result: Some(result),
            error: None,
        }
    }

    pub fn err(id: u64, code: JsonRpcErrorCode, message: impl Into<String>) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_string(),
            id,
            result: None,
            error: Some(JsonRpcErrorPayload {
                code: code.code(),
                message: message.into(),
                data: None,
            }),
        }
    }

    pub fn validate(&self) -> Result<(), JsonRpcFrameError> {
        if self.jsonrpc != JSONRPC_VERSION {
            return Err(JsonRpcFrameError::UnsupportedVersion(self.jsonrpc.clone()));
        }
        if self.result.is_some() == self.error.is_some() {
            return Err(JsonRpcFrameError::AmbiguousResponseOutcome);
        }
        Ok(())
    }
}

pub fn encode_request_line(request: &JsonRpcRequest) -> Result<String, JsonRpcFrameError> {
    request.validate()?;
    let mut out = serde_json::to_string(request)?;
    out.push('\n');
    Ok(out)
}

pub fn decode_request_line(line: &str) -> Result<JsonRpcRequest, JsonRpcFrameError> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err(JsonRpcFrameError::EmptyFrame);
    }
    let req: JsonRpcRequest = serde_json::from_str(trimmed)?;
    req.validate()?;
    Ok(req)
}

pub fn encode_response_line(response: &JsonRpcResponse) -> Result<String, JsonRpcFrameError> {
    response.validate()?;
    let mut out = serde_json::to_string(response)?;
    out.push('\n');
    Ok(out)
}

pub fn decode_response_line(line: &str) -> Result<JsonRpcResponse, JsonRpcFrameError> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err(JsonRpcFrameError::EmptyFrame);
    }
    let resp: JsonRpcResponse = serde_json::from_str(trimmed)?;
    resp.validate()?;
    Ok(resp)
}
