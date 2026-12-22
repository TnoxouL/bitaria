use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bitaria_protocol::{
    JsonRpcErrorCode, JsonRpcResponse, PROVIDER_PROTOCOL_VERSION, ProviderHandshake,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::error::ProviderHostError;
use crate::process::{ProviderLaunchConfig, StdioProviderProcess};
use crate::vault::CredentialVault;

pub struct StdioProviderHost {
    launch_config: ProviderLaunchConfig,
    provider_id: String,
    vault: Arc<dyn CredentialVault>,
    default_timeout: Duration,
    active_process: Mutex<Option<Arc<StdioProviderProcess>>>,
    cached_handshake: Mutex<Option<ProviderHandshake>>,
    lifecycle_gate: Mutex<()>,
    closed: AtomicBool,
}

impl StdioProviderHost {
    pub fn new(
        launch_config: ProviderLaunchConfig,
        provider_id: impl Into<String>,
        vault: Arc<dyn CredentialVault>,
    ) -> Self {
        Self {
            launch_config,
            provider_id: provider_id.into(),
            vault,
            default_timeout: Duration::from_secs(15),
            active_process: Mutex::new(None),
            cached_handshake: Mutex::new(None),
            lifecycle_gate: Mutex::new(()),
            closed: AtomicBool::new(false),
        }
    }

    pub fn with_default_timeout(mut self, timeout: Duration) -> Self {
        self.default_timeout = timeout;
        self
    }

    pub fn provider_id(&self) -> &str {
        &self.provider_id
    }

    pub fn vault(&self) -> &Arc<dyn CredentialVault> {
        &self.vault
    }

    pub fn default_timeout(&self) -> Duration {
        self.default_timeout
    }

    pub fn active_pid(&self) -> Option<u32> {
        let current = self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()?;
        if current.is_alive() {
            Some(current.pid())
        } else {
            None
        }
    }

    pub fn cached_handshake(&self) -> Option<ProviderHandshake> {
        self.cached_handshake
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn call<T: DeserializeOwned>(
        &self,
        method: &str,
        params: Value,
    ) -> Result<T, ProviderHostError> {
        self.call_with_timeout(method, params, self.default_timeout)
    }

    pub fn call_with_timeout<T: DeserializeOwned>(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<T, ProviderHostError> {
        let proc = self.ensure_process(None)?;
        match Self::invoke_typed::<T>(&proc, method, params.clone(), timeout) {
            Ok(output) => Ok(output),
            Err(err) if err.is_transport_broken() => {
                let recovered = self.ensure_process(Some(&proc))?;
                Self::invoke_typed::<T>(&recovered, method, params, timeout)
            }
            Err(err) => Err(err),
        }
    }

    pub fn call_if_alive<T: DeserializeOwned>(
        &self,
        method: &str,
        params: Value,
    ) -> Result<Option<T>, ProviderHostError> {
        if self.closed.load(Ordering::Acquire) {
            return Ok(None);
        }
        let existing = self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        let Some(proc) = existing else {
            return Ok(None);
        };
        if !proc.is_alive() {
            return Ok(None);
        }
        match Self::invoke_typed::<T>(&proc, method, params, self.default_timeout) {
            Ok(output) => Ok(Some(output)),
            Err(err) if err.is_transport_broken() => Ok(None),
            Err(err) => Err(err),
        }
    }

    pub fn shutdown(&self) {
        self.closed.store(true, Ordering::Release);
        let _gate = self
            .lifecycle_gate
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let old = self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take();
        if let Some(proc) = old {
            proc.shutdown();
        }
    }

    pub(crate) fn verify_handshake(
        &self,
        handshake: ProviderHandshake,
    ) -> Result<ProviderHandshake, ProviderHostError> {
        if handshake.protocol_version != PROVIDER_PROTOCOL_VERSION {
            return Err(ProviderHostError::ProtocolVersionMismatch {
                expected: PROVIDER_PROTOCOL_VERSION,
                actual: handshake.protocol_version,
            });
        }
        if handshake.provider_id != self.provider_id {
            return Err(ProviderHostError::ProviderIdMismatch {
                expected: self.provider_id.clone(),
                actual: handshake.provider_id,
            });
        }
        *self
            .cached_handshake
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(handshake.clone());
        Ok(handshake)
    }

    fn ensure_process(
        &self,
        failed: Option<&Arc<StdioProviderProcess>>,
    ) -> Result<Arc<StdioProviderProcess>, ProviderHostError> {
        if self.closed.load(Ordering::Acquire) {
            return Err(ProviderHostError::HostShutDown);
        }
        if failed.is_none() {
            let existing = self
                .active_process
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .clone();
            if let Some(proc) = existing
                && proc.is_alive()
            {
                return Ok(proc);
            }
        }

        let _gate = self
            .lifecycle_gate
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if self.closed.load(Ordering::Acquire) {
            return Err(ProviderHostError::HostShutDown);
        }

        let current_opt = self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        if let Some(current) = current_opt {
            let is_same_failed = failed.is_some_and(|stale| Arc::ptr_eq(&current, stale));
            if !is_same_failed && current.is_alive() {
                return Ok(current);
            }
        }

        let stale_old = self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take();
        if let Some(old_proc) = stale_old {
            old_proc.shutdown();
        }

        let fresh = Arc::new(StdioProviderProcess::spawn(&self.launch_config)?);
        if let Err(init_err) = self.initialize_fresh_process(&fresh) {
            fresh.shutdown();
            return Err(init_err);
        }

        *self
            .active_process
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Arc::clone(&fresh));
        Ok(fresh)
    }

    fn initialize_fresh_process(
        &self,
        proc: &StdioProviderProcess,
    ) -> Result<(), ProviderHostError> {
        let raw_handshake: ProviderHandshake =
            Self::invoke_typed(proc, "provider.handshake", json!({}), self.default_timeout)?;
        self.verify_handshake(raw_handshake)?;

        if let Some(saved_cookie) = self.vault.load_secret(&self.provider_id)?
            && !saved_cookie.is_empty()
        {
            let _: Value = Self::invoke_typed(
                proc,
                "auth.import_cookies",
                json!({ "cookie_snapshot": saved_cookie }),
                self.default_timeout,
            )?;
        }

        Ok(())
    }

    fn invoke_typed<T: DeserializeOwned>(
        proc: &StdioProviderProcess,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<T, ProviderHostError> {
        let response = proc.call_raw(method, params, timeout)?;
        Self::decode_response_payload(method, response)
    }

    fn decode_response_payload<T: DeserializeOwned>(
        method: &str,
        response: JsonRpcResponse,
    ) -> Result<T, ProviderHostError> {
        if let Some(err_payload) = response.error {
            return Err(ProviderHostError::RemoteRpc {
                method: method.to_string(),
                code: err_payload.code,
                known_code: JsonRpcErrorCode::from_code(err_payload.code),
                message: err_payload.message,
                data: err_payload.data,
            });
        }

        let result_val = response.result.unwrap_or(Value::Null);
        serde_json::from_value(result_val).map_err(|source| ProviderHostError::PayloadDeserialize {
            method: method.to_string(),
            source,
        })
    }
}

impl Drop for StdioProviderHost {
    fn drop(&mut self) {
        self.shutdown();
    }
}
