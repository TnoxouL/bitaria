use std::collections::HashMap;
use std::io::Read;
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use bitaria_protocol::{
    AudioQualityTier, AuthSessionStatus, LyricBundle, PlaylistDetail, PlaylistSummary,
    ProviderCapabilities, ProviderHandshake, QrLoginTicket, QrPollState, ResolvedAudioStream,
    SearchCategory, SearchPage, TrackSummary,
};
use hmac::{Hmac, Mac};
use md5::{Digest as _, Md5};
use rquickjs::{Context, Function, Object, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha1::Sha1;
use sha2::Sha256;
use url::{Host, Url};

use crate::error::ProviderHostError;
use crate::registry::AudioSourceProvider;
use crate::vault::CredentialVault;

const DEFAULT_MEMORY_LIMIT_BYTES: usize = 32 * 1024 * 1024;
const DEFAULT_EXEC_TIMEOUT_MS: u64 = 5_000;
const DEFAULT_HTTP_TIMEOUT_MS: u64 = 15_000;
const DEFAULT_HTTP_MAX_BODY_BYTES: usize = 10 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsProviderManifest {
    pub provider_id: String,
    pub display_name: String,
    pub version: String,
    #[serde(default)]
    pub allowed_hosts: Vec<String>,
    #[serde(default)]
    pub allow_private_network: bool,
    #[serde(default)]
    pub private_network_authorized: bool,
    #[serde(default = "default_memory_limit")]
    pub memory_limit_bytes: usize,
    #[serde(default = "default_exec_timeout")]
    pub execution_timeout_ms: u64,
}

fn default_memory_limit() -> usize {
    DEFAULT_MEMORY_LIMIT_BYTES
}

fn default_exec_timeout() -> u64 {
    DEFAULT_EXEC_TIMEOUT_MS
}

pub trait SandboxStorageBridge: Send + Sync {
    fn kv_get(&self, plugin_id: &str, namespace: &str, key: &str) -> Option<String>;
    fn kv_set(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
        value_json: &str,
        ttl_ms: Option<u64>,
    );
    fn kv_delete(&self, plugin_id: &str, namespace: &str, key: &str);
}

#[derive(Default)]
pub struct MemorySandboxStorage {
    entries: Mutex<HashMap<(String, String, String), String>>,
}

impl SandboxStorageBridge for MemorySandboxStorage {
    fn kv_get(&self, plugin_id: &str, namespace: &str, key: &str) -> Option<String> {
        self.entries
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .get(&(
                plugin_id.to_string(),
                namespace.to_string(),
                key.to_string(),
            ))
            .cloned()
    }

    fn kv_set(
        &self,
        plugin_id: &str,
        namespace: &str,
        key: &str,
        value_json: &str,
        _ttl_ms: Option<u64>,
    ) {
        self.entries
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .insert(
                (
                    plugin_id.to_string(),
                    namespace.to_string(),
                    key.to_string(),
                ),
                value_json.to_string(),
            );
    }

    fn kv_delete(&self, plugin_id: &str, namespace: &str, key: &str) {
        self.entries
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&(
                plugin_id.to_string(),
                namespace.to_string(),
                key.to_string(),
            ));
    }
}

#[derive(Debug, Clone)]
pub struct SandboxHttpPolicy {
    pub allowed_hosts: Vec<String>,
    pub allow_private_network: bool,
    pub private_network_authorized: bool,
    pub timeout_ms: u64,
    pub max_body_bytes: usize,
}

impl SandboxHttpPolicy {
    pub fn from_manifest(manifest: &JsProviderManifest) -> Self {
        Self {
            allowed_hosts: manifest.allowed_hosts.clone(),
            allow_private_network: manifest.allow_private_network,
            private_network_authorized: manifest.private_network_authorized,
            timeout_ms: DEFAULT_HTTP_TIMEOUT_MS,
            max_body_bytes: DEFAULT_HTTP_MAX_BODY_BYTES,
        }
    }

    pub fn validate_url(&self, raw_url: &str) -> Result<Url, String> {
        let parsed = Url::parse(raw_url).map_err(|e| format!("invalid url: {e}"))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err(format!("unsupported url scheme: {}", parsed.scheme()));
        }
        let host = parsed
            .host()
            .ok_or_else(|| "url missing host".to_string())?;
        let host_str = match host {
            Host::Domain(d) => d.to_ascii_lowercase(),
            Host::Ipv4(ip) => ip.to_string(),
            Host::Ipv6(ip) => ip.to_string(),
        };

        if is_private_or_loopback(&host)
            && !(self.allow_private_network && self.private_network_authorized)
        {
            return Err(format!(
                "private or loopback network access denied for host: {host_str}"
            ));
        }

        if !self.host_allowed(&host_str) {
            return Err(format!(
                "host '{host_str}' is not in manifest allowed_hosts"
            ));
        }
        Ok(parsed)
    }

    fn host_allowed(&self, host_lower: &str) -> bool {
        self.allowed_hosts.iter().any(|pattern| {
            let pat = pattern.trim().to_ascii_lowercase();
            if let Some(suffix) = pat.strip_prefix("*.") {
                host_lower == suffix || host_lower.ends_with(&format!(".{suffix}"))
            } else {
                host_lower == pat
            }
        })
    }
}

fn is_private_or_loopback(host: &Host<&str>) -> bool {
    match host {
        Host::Domain(d) => {
            let low = d.to_ascii_lowercase();
            low == "localhost" || low.ends_with(".localhost") || low.ends_with(".local")
        }
        Host::Ipv4(ip) => {
            ip.is_loopback()
                || ip.is_private()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
        }
        Host::Ipv6(ip) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || (ip.segments()[0] & 0xfe00) == 0xfc00
                || (ip.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

#[derive(Debug, Deserialize)]
struct JsHttpRequest {
    url: String,
    #[serde(default = "default_method")]
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    response_encoding: Option<String>,
    #[serde(default)]
    follow_redirects: Option<bool>,
}

fn default_method() -> String {
    "GET".to_string()
}

fn execute_sandbox_http(policy: &SandboxHttpPolicy, req_json: &str) -> Result<String, String> {
    let req: JsHttpRequest =
        serde_json::from_str(req_json).map_err(|e| format!("invalid http request json: {e}"))?;
    let valid_url = policy.validate_url(&req.url)?;
    if let Ok(ip) = valid_url.host_str().unwrap_or_default().parse::<IpAddr>() {
        let host_check = match ip {
            IpAddr::V4(v4) => Host::Ipv4(v4),
            IpAddr::V6(v6) => Host::Ipv6(v6),
        };
        if is_private_or_loopback(&host_check)
            && !(policy.allow_private_network && policy.private_network_authorized)
        {
            return Err(format!("private ip denied: {ip}"));
        }
    }

    let mut builder = ureq::AgentBuilder::new().timeout(Duration::from_millis(policy.timeout_ms));
    if req.follow_redirects == Some(false) {
        builder = builder.redirects(0);
    }
    let agent = builder.build();
    let method = req.method.trim().to_ascii_uppercase();
    let mut call = agent.request(&method, valid_url.as_str());
    for (k, v) in &req.headers {
        call = call.set(k, v);
    }

    let response = match req.body {
        Some(body) if !matches!(method.as_str(), "GET" | "HEAD") => call.send_string(&body),
        _ => call.call(),
    };

    let resp = match response {
        Ok(resp) => resp,
        Err(ureq::Error::Status(_, resp)) => resp,
        Err(ureq::Error::Transport(err)) => return Err(format!("http transport error: {err}")),
    };
    let status = resp.status();
    let mut resp_headers = HashMap::new();
    for name in resp.headers_names() {
        if let Some(val) = resp.header(&name) {
            resp_headers.insert(name.to_ascii_lowercase(), val.to_string());
        }
    }
    let set_cookies: Vec<String> = resp
        .all("set-cookie")
        .into_iter()
        .map(ToOwned::to_owned)
        .collect();
    let reader = resp.into_reader();

    let mut bytes = Vec::new();
    let limit = (policy.max_body_bytes + 1) as u64;
    reader
        .take(limit)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("read response failed: {e}"))?;
    if bytes.len() > policy.max_body_bytes {
        return Err(format!(
            "response body exceeded {} bytes limit",
            policy.max_body_bytes
        ));
    }
    let body_text = if req
        .response_encoding
        .as_deref()
        .is_some_and(|e| e.eq_ignore_ascii_case("base64"))
    {
        BASE64_STD.encode(&bytes)
    } else {
        String::from_utf8_lossy(&bytes).into_owned()
    };
    Ok(json!({
        "status": status,
        "headers": resp_headers,
        "set_cookies": set_cookies,
        "body": body_text,
    })
    .to_string())
}

fn to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub struct JsProviderSandbox {
    manifest: JsProviderManifest,
    script_source: String,
    http_policy: SandboxHttpPolicy,
    vault: Arc<dyn CredentialVault>,
    storage: Arc<dyn SandboxStorageBridge>,
}

impl JsProviderSandbox {
    pub fn new(
        manifest: JsProviderManifest,
        script_source: impl Into<String>,
        vault: Arc<dyn CredentialVault>,
        storage: Arc<dyn SandboxStorageBridge>,
    ) -> Result<Self, ProviderHostError> {
        let pid = manifest.provider_id.trim();
        if pid.is_empty() {
            return Err(ProviderHostError::InvalidProviderId(
                "js provider_id must not be empty".to_string(),
            ));
        }
        let http_policy = SandboxHttpPolicy::from_manifest(&manifest);
        Ok(Self {
            manifest,
            script_source: script_source.into(),
            http_policy,
            vault,
            storage,
        })
    }

    pub fn manifest(&self) -> &JsProviderManifest {
        &self.manifest
    }

    pub fn call_method<T: for<'de> Deserialize<'de>>(
        &self,
        method: &str,
        params: Value,
    ) -> Result<T, ProviderHostError> {
        let raw_json = self.invoke_raw(method, params)?;
        serde_json::from_str(&raw_json).map_err(|source| ProviderHostError::PayloadDeserialize {
            method: method.to_string(),
            source,
        })
    }

    fn invoke_raw(&self, method: &str, params: Value) -> Result<String, ProviderHostError> {
        let rt = Runtime::new().map_err(|e| ProviderHostError::RemoteRpc {
            method: method.to_string(),
            code: -32099,
            known_code: None,
            message: format!("rquickjs runtime init failed: {e}"),
            data: None,
        })?;
        rt.set_memory_limit(self.manifest.memory_limit_bytes);
        let deadline = Instant::now() + Duration::from_millis(self.manifest.execution_timeout_ms);
        rt.set_interrupt_handler(Some(Box::new(move || Instant::now() >= deadline)));

        let ctx = Context::full(&rt).map_err(|e| ProviderHostError::RemoteRpc {
            method: method.to_string(),
            code: -32099,
            known_code: None,
            message: format!("rquickjs context init failed: {e}"),
            data: None,
        })?;

        let params_json =
            serde_json::to_string(&params).map_err(ProviderHostError::PayloadSerialize)?;
        let policy = self.http_policy.clone();
        let vault = Arc::clone(&self.vault);
        let storage = Arc::clone(&self.storage);
        let pid = self.manifest.provider_id.clone();

        ctx.with(|ctx| {
            let globals = ctx.globals();
            let host = Object::new(ctx.clone()).map_err(|e| rpc_err(method, e.to_string()))?;

            let http_policy = policy.clone();
            let http_fn = Function::new(ctx.clone(), move |req_json: String| -> String {
                match execute_sandbox_http(&http_policy, &req_json) {
                    Ok(ok) => ok,
                    Err(err) => json!({ "error": err }).to_string(),
                }
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("httpRequest", http_fn)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let md5_fn = Function::new(ctx.clone(), |text: String| -> String {
                let digest = Md5::digest(text.as_bytes());
                to_hex(&digest)
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("cryptoMd5", md5_fn)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let sha1_fn = Function::new(ctx.clone(), |text: String| -> String {
                let digest = Sha1::digest(text.as_bytes());
                to_hex(&digest)
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("cryptoSha1", sha1_fn)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let sha256_fn = Function::new(ctx.clone(), |text: String| -> String {
                let digest = Sha256::digest(text.as_bytes());
                to_hex(&digest)
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("cryptoSha256", sha256_fn)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let hmac_fn = Function::new(ctx.clone(), |key: String, text: String| -> String {
                type HmacSha256 = Hmac<Sha256>;
                if let Ok(mut mac) = HmacSha256::new_from_slice(key.as_bytes()) {
                    mac.update(text.as_bytes());
                    to_hex(&mac.finalize().into_bytes())
                } else {
                    String::new()
                }
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("cryptoHmacSha256", hmac_fn)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let b64_enc = Function::new(ctx.clone(), |text: String| -> String {
                BASE64_STD.encode(text.as_bytes())
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("base64Encode", b64_enc)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let b64_dec = Function::new(ctx.clone(), |text: String| -> String {
                BASE64_STD
                    .decode(text.as_bytes())
                    .ok()
                    .and_then(|b| String::from_utf8(b).ok())
                    .unwrap_or_default()
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("base64Decode", b64_dec)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let sec_get_vault = Arc::clone(&vault);
            let sec_get_pid = pid.clone();
            let sec_get = Function::new(ctx.clone(), move || -> String {
                sec_get_vault
                    .load_secret(&sec_get_pid)
                    .ok()
                    .flatten()
                    .unwrap_or_default()
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("secretGet", sec_get)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let sec_set_vault = Arc::clone(&vault);
            let sec_set_pid = pid.clone();
            let sec_set = Function::new(ctx.clone(), move |val: String| -> bool {
                if val.trim().is_empty() {
                    sec_set_vault.purge_secret(&sec_set_pid).is_ok()
                } else {
                    sec_set_vault.save_secret(&sec_set_pid, &val).is_ok()
                }
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("secretSet", sec_set)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let kv_get_store = Arc::clone(&storage);
            let kv_get_pid = pid.clone();
            let kv_get = Function::new(ctx.clone(), move |ns: String, key: String| -> String {
                kv_get_store
                    .kv_get(&kv_get_pid, &ns, &key)
                    .unwrap_or_default()
            })
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("storageGet", kv_get)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            let kv_set_store = Arc::clone(&storage);
            let kv_set_pid = pid.clone();
            let kv_set = Function::new(
                ctx.clone(),
                move |ns: String, key: String, val: String, ttl_ms: i64| -> bool {
                    let ttl = u64::try_from(ttl_ms).ok().filter(|&v| v > 0);
                    kv_set_store.kv_set(&kv_set_pid, &ns, &key, &val, ttl);
                    true
                },
            )
            .map_err(|e| rpc_err(method, e.to_string()))?;
            host.set("storageSet", kv_set)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            globals
                .set("host", host)
                .map_err(|e| rpc_err(method, e.to_string()))?;

            ctx.eval::<(), _>(self.script_source.as_str())
                .map_err(|e| map_js_eval_err(method, &ctx, e, deadline))?;

            let invoke_js = format!(
                "(function() {{ \
                    const p = globalThis.bitariaProvider; \
                    if (!p || typeof p[{m}] !== 'function') {{ \
                        throw new Error('UNSUPPORTED_METHOD:' + {m}); \
                    }} \
                    const res = p[{m}](JSON.parse({p})); \
                    return JSON.stringify(res); \
                }})()",
                m = serde_json::to_string(method).unwrap_or_default(),
                p = serde_json::to_string(&params_json).unwrap_or_default(),
            );
            ctx.eval::<String, _>(invoke_js)
                .map_err(|e| map_js_eval_err(method, &ctx, e, deadline))
        })
    }
}

fn rpc_err(method: &str, message: String) -> ProviderHostError {
    ProviderHostError::RemoteRpc {
        method: method.to_string(),
        code: -32098,
        known_code: None,
        message,
        data: None,
    }
}

fn map_js_eval_err(
    method: &str,
    ctx: &rquickjs::Ctx<'_>,
    err: rquickjs::Error,
    deadline: Instant,
) -> ProviderHostError {
    if Instant::now() >= deadline {
        return ProviderHostError::RequestTimeout {
            method: method.to_string(),
            id: 0,
            timeout_ms: 0,
        };
    }
    let detail = if let Some(exc) = ctx.catch().into_exception() {
        exc.message().unwrap_or_else(|| err.to_string())
    } else {
        err.to_string()
    };
    if detail.contains("UNSUPPORTED_METHOD:") {
        return ProviderHostError::UnsupportedCapability {
            provider_id: "js-plugin".to_string(),
            capability: "method",
        };
    }
    rpc_err(method, detail)
}

impl AudioSourceProvider for JsProviderSandbox {
    fn provider_id(&self) -> &str {
        &self.manifest.provider_id
    }

    fn handshake(&self) -> Result<ProviderHandshake, ProviderHostError> {
        self.call_method("handshake", json!({}))
    }

    fn search(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, ProviderHostError> {
        self.call_method(
            "search",
            json!({
                "keywords": keywords,
                "category": category,
                "limit": limit,
                "offset": offset,
            }),
        )
    }

    fn resolve_stream(
        &self,
        track_id: &str,
        tier: AudioQualityTier,
        allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError> {
        self.call_method(
            "resolveStream",
            json!({
                "track_id": track_id,
                "tier": tier,
                "allow_unblock": allow_unblock,
            }),
        )
    }

    fn get_lyric(&self, track_id: &str, is_cloud: bool) -> Result<LyricBundle, ProviderHostError> {
        self.call_method(
            "getLyric",
            json!({
                "track_id": track_id,
                "is_cloud": is_cloud,
            }),
        )
    }

    fn user_playlists(
        &self,
        user_id: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        self.call_method(
            "userPlaylists",
            json!({
                "user_id": user_id,
                "limit": limit,
                "offset": offset,
            }),
        )
    }

    fn playlist_detail(&self, playlist_id: &str) -> Result<PlaylistDetail, ProviderHostError> {
        self.call_method("playlistDetail", json!({ "playlist_id": playlist_id }))
    }

    fn qr_create(&self) -> Result<QrLoginTicket, ProviderHostError> {
        self.call_method("qrCreate", json!({}))
    }

    fn qr_poll(&self, unikey: &str) -> Result<QrPollState, ProviderHostError> {
        self.call_method("qrPoll", json!({ "unikey": unikey }))
    }

    fn auth_status(&self) -> Result<AuthSessionStatus, ProviderHostError> {
        self.call_method("authStatus", json!({}))
    }

    fn auth_logout(&self) -> Result<(), ProviderHostError> {
        let _: Value = self.call_method("authLogout", json!({}))?;
        Ok(())
    }

    fn import_cookies(&self, cookie_snapshot: &str) -> Result<(), ProviderHostError> {
        let _: Value = self.call_method(
            "importCookies",
            json!({ "cookie_snapshot": cookie_snapshot }),
        )?;
        Ok(())
    }

    fn daily_recommend(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        self.call_method("dailyRecommend", json!({}))
    }

    fn personal_fm(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        self.call_method("personalFm", json!({}))
    }

    fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        self.call_method("recommendPlaylists", json!({}))
    }

    fn toplists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        self.call_method("toplists", json!({}))
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            qr_login: true,
            ..ProviderCapabilities::default()
        }
    }

    fn invoke_extension(
        &self,
        action: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, ProviderHostError> {
        self.call_method(
            "invokeExtension",
            json!({
                "action": action,
                "params": params,
            }),
        )
    }
}
