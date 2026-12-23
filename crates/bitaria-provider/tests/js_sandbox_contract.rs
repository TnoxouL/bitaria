use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;

use bitaria_protocol::{AudioQualityTier, SearchCategory};
use bitaria_provider::{
    AudioSourceProvider, CredentialVault, JsProviderManifest, JsProviderSandbox,
    MemoryCredentialVault, MemorySandboxStorage, ProviderHostError, ProviderRegistry,
    SandboxHttpPolicy, SandboxStorageBridge,
};

#[test]
fn http_policy_enforces_whitelist_and_private_network_guard() {
    let manifest = JsProviderManifest {
        provider_id: "demo".to_string(),
        display_name: "Demo".to_string(),
        version: "0.1.0".to_string(),
        allowed_hosts: vec!["*.example.com".to_string(), "127.0.0.1".to_string()],
        allow_private_network: false,
        private_network_authorized: false,
        memory_limit_bytes: 16 * 1024 * 1024,
        execution_timeout_ms: 2_000,
    };
    let policy = SandboxHttpPolicy::from_manifest(&manifest);

    assert!(policy.validate_url("https://api.example.com/v1").is_ok());
    assert!(policy.validate_url("https://evil.org/steal").is_err());
    assert!(policy.validate_url("http://127.0.0.1:8080/local").is_err());
    assert!(policy.validate_url("http://192.168.1.5/nas").is_err());
    assert!(policy.validate_url("file:///etc/passwd").is_err());

    let mut nas_manifest = manifest;
    nas_manifest.allow_private_network = true;
    nas_manifest.private_network_authorized = true;
    let nas_policy = SandboxHttpPolicy::from_manifest(&nas_manifest);
    assert!(
        nas_policy
            .validate_url("http://127.0.0.1:8080/rest")
            .is_ok()
    );
}

#[test]
fn minimal_three_method_js_provider_works_in_registry_and_enforces_isolation() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let port = listener.local_addr().expect("addr").port();
    let srv = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buf = [0_u8; 1024];
            let _ = stream.read(&mut buf);
            let body = concat!(
                r#"{"items":[{"id":"js-99","title":"Sandbox Song","#,
                r#""artists":["JS Artist"],"album":"Demo"}]}"#
            );
            let resp = format!(
                concat!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n",
                    "Content-Length: {}\r\nConnection: close\r\n\r\n{}"
                ),
                body.len(),
                body
            );
            let _ = stream.write_all(resp.as_bytes());
        }
    });

    let script = format!(
        r#"
        globalThis.bitariaProvider = {{
          handshake() {{
            host.storageSet("meta", "hash", host.cryptoSha256("bitaria"), 0);
            return {{
              provider_id: "demo_js",
              display_name: "Demo JS",
              protocol_version: 1,
              capabilities: ["search"]
            }};
          }},
          search(req) {{
            const raw = host.httpRequest(JSON.stringify({{
              url: "http://127.0.0.1:{port}/search?q=" + req.keywords,
              method: "GET"
            }}));
            const resp = JSON.parse(raw);
            if (resp.error) throw new Error(resp.error);
            const data = JSON.parse(resp.body);
            return {{
              tracks: data.items.map(it => ({{
                id: it.id,
                provider_id: "demo_js",
                title: it.title,
                artists: it.artists,
                artist_ids: [],
                album: it.album,
                album_id: null,
                cover_url: null,
                duration_ms: 180000,
                is_cloud: false,
                is_podcast: false
              }})),
              playlists: [],
              total: data.items.length,
              has_more: false
            }};
          }},
          resolveStream(req) {{
            const tok = host.secretGet();
            return {{
              url: "http://127.0.0.1:{port}/stream/" + req.track_id + "?t=" + tok,
              headers: [],
              container_hint: "flac",
              declared_bitrate_bps: 1411000,
              size_bytes: null,
              expires_at_unix_ms: null,
              origin_tag: {{ kind: "official_original" }}
            }};
          }}
        }};
        "#
    );

    let vault = Arc::new(MemoryCredentialVault::default());
    vault.save_secret("demo_js", "own-token").expect("save own");
    vault
        .save_secret("netease", "secret-netease-cookie")
        .expect("save other");
    let storage = Arc::new(MemorySandboxStorage::default());

    let manifest = JsProviderManifest {
        provider_id: "demo_js".to_string(),
        display_name: "Demo JS".to_string(),
        version: "0.1.0".to_string(),
        allowed_hosts: vec!["127.0.0.1".to_string()],
        allow_private_network: true,
        private_network_authorized: true,
        memory_limit_bytes: 16 * 1024 * 1024,
        execution_timeout_ms: 2_000,
    };

    let sandbox = Arc::new(
        JsProviderSandbox::new(manifest, script, vault, storage.clone()).expect("create sandbox"),
    );
    let registry = ProviderRegistry::new();
    registry
        .register(sandbox.clone() as Arc<dyn AudioSourceProvider>)
        .expect("register");

    let hs = sandbox.handshake().expect("handshake");
    assert_eq!(hs.provider_id, "demo_js");
    assert_eq!(
        storage
            .kv_get("demo_js", "meta", "hash")
            .unwrap_or_default()
            .len(),
        64
    );

    let page = registry.search_all("Sandbox", SearchCategory::Track, 10, 0);
    assert_eq!(page.tracks.len(), 1);
    assert_eq!(page.tracks[0].title, "Sandbox Song");

    let stream = registry
        .resolve_stream("demo_js", "js-99", AudioQualityTier::Lossless, false)
        .expect("resolve stream");
    assert!(stream.url.contains("t=own-token"));
    assert!(!stream.url.contains("secret-netease-cookie"));

    let _ = srv.join();
}

#[test]
fn infinite_loop_script_is_interrupted_by_timeout() {
    let manifest = JsProviderManifest {
        provider_id: "bad_js".to_string(),
        display_name: "Bad JS".to_string(),
        version: "0.1.0".to_string(),
        allowed_hosts: Vec::new(),
        allow_private_network: false,
        private_network_authorized: false,
        memory_limit_bytes: 8 * 1024 * 1024,
        execution_timeout_ms: 80,
    };
    let sandbox = JsProviderSandbox::new(
        manifest,
        "globalThis.bitariaProvider = { handshake() { while (true) {} } };",
        Arc::new(MemoryCredentialVault::default()),
        Arc::new(MemorySandboxStorage::default()),
    )
    .expect("create sandbox");

    let err = sandbox.handshake().expect_err("must timeout");
    assert!(matches!(err, ProviderHostError::RequestTimeout { .. }));
}
