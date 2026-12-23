use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use bitaria_protocol::{
    AudioQualityTier, ProviderCapability, QrPollState, SearchCategory, SourceOriginTag,
};
use bitaria_provider::{
    CredentialVault, MemoryCredentialVault, NETEASE_PROVIDER_ID, NeteaseProviderClient,
    ObfuscatedFileVault, PlatformCredentialVault, ProviderHostError, ProviderLaunchConfig,
    StdioProviderHost, default_provider_data_dir, default_providers_root_dir,
};

static TEMP_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "bitaria_provider_test_{}_{}_{}_{}",
            label,
            std::process::id(),
            nanos,
            seq
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        Self { path: dir }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn mock_sidecar_python_script() -> &'static str {
    r#"
import json
import os
import sys
import threading
import time

log_path = os.environ.get("MOCK_EVENT_LOG", "")
pid_log_path = os.environ.get("MOCK_PID_LOG", "")
protocol_ver = int(os.environ.get("MOCK_PROTOCOL_VERSION", "1"))
write_lock = threading.Lock()
state_lock = threading.Lock()
session_cookie = ""

if pid_log_path:
    with open(pid_log_path, "a", encoding="utf-8") as pf:
        pf.write(str(os.getpid()) + "\n")

def record_event(method, params):
    if not log_path:
        return
    with write_lock:
        with open(log_path, "a", encoding="utf-8") as lf:
            lf.write(json.dumps({"pid": os.getpid(), "method": method, "params": params}) + "\n")

def send_obj(payload):
    line = json.dumps(payload, separators=(",", ":")) + "\n"
    with write_lock:
        sys.stdout.write(line)
        sys.stdout.flush()

def handle_line(raw_line):
    global session_cookie
    req = json.loads(raw_line)
    req_id = req["id"]
    method = req["method"]
    params = req.get("params") or {}
    record_event(method, params)

    if method == "provider.handshake":
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "provider_id": "netease",
                "display_name": "NetEase Cloud Music",
                "protocol_version": protocol_ver,
                "capabilities": ["qr_login", "search", "user_playlists", "word_by_word_lyric", "scrobble"]
            }
        })
        return

    if method == "auth.import_cookies":
        with state_lock:
            session_cookie = params["cookie_snapshot"]
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    if method == "auth.export_cookies":
        with state_lock:
            snap = session_cookie
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"cookie_snapshot": snap}})
        return

    if method == "auth.qr_create":
        url = "https:" + "/" + "/music.163.com/login?codekey=uk_test_1"
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"unikey": "uk_test_1", "qr_url": url}})
        return

    if method == "auth.qr_poll":
        unikey = params["unikey"]
        if unikey == "uk_wait":
            send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"status": "waiting_scan"}})
        else:
            snap = "MUSIC_U=secret_session_token_999; __csrf=csrf_abc"
            with state_lock:
                session_cookie = snap
            send_obj({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"status": "authorized", "cookie_snapshot": snap}
            })
        return

    if method == "auth.status":
        with state_lock:
            logged = bool(session_cookie)
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "logged_in": logged,
                "user_id": 778899 if logged else None,
                "nickname": "Audiophile" if logged else None,
                "avatar_url": None,
                "vip_type": 11 if logged else None
            }
        })
        return

    if method == "auth.refresh":
        with state_lock:
            session_cookie = "MUSIC_U=refreshed_token_2026; __csrf=csrf_new"
            snap = session_cookie
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"cookie_snapshot": snap}})
        return

    if method == "auth.logout":
        with state_lock:
            session_cookie = ""
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    if method == "lyric.get":
        track_id = params["id"]
        is_cloud = params["is_cloud"]
        if track_id.startswith("delay_"):
            delay_ms = int(track_id.split("_")[1])
            time.sleep(delay_ms / 1000.0)
        sys.stderr.write("diagnostic trace for " + track_id + "\n")
        sys.stderr.flush()
        cloud_str = "true" if is_cloud else "false"
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "original_lrc": f"[00:00.00]track={track_id};cloud={cloud_str}",
                "translated_lrc": None,
                "romanized_lrc": None,
                "word_by_word_yrc": None,
                "word_translated_lrc": None
            }
        })
        return

    if method == "track.resolve_stream":
        with state_lock:
            has_cookie = "MUSIC_U=" in session_cookie
        if not has_cookie:
            send_obj({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32001, "message": "login required"}
            })
            return
        stream_url = "https:" + "/" + f"/stream.example.invalid/{params['id']}.{params['level']}.flac"
        origin_kind = (
            "unblocked_third_party_replacement"
            if params["allow_unblock"]
            else "official_original"
        )
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "url": stream_url,
                "headers": [{"name": "User-Agent", "value": "BitAria"}],
                "container_hint": "flac",
                "declared_bitrate_bps": 1411200,
                "size_bytes": 40960000,
                "expires_at_unix_ms": 1999999999000,
                "origin_tag": {"kind": origin_kind}
            }
        })
        return

    if method == "catalog.search":
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tracks": [{
                    "id": "t_search_1",
                    "provider_id": "netease",
                    "title": params["keywords"] + ":" + params["category"],
                    "artists": ["Artist A"],
                    "album": "Album A",
                    "cover_url": None,
                    "duration_ms": 210000,
                    "is_cloud": False,
                    "is_podcast": False
                }],
                "playlists": [],
                "total": params["limit"] + params["offset"],
                "has_more": False
            }
        })
        return

    if method == "catalog.user_playlists":
        uid_label = params.get("uid") or "self"
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": [{
                "id": "pl_" + uid_label,
                "title": "Favorites",
                "cover_url": None,
                "track_count": params["limit"],
                "creator_name": uid_label
            }]
        })
        return

    if method == "catalog.playlist_detail":
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "summary": {
                    "id": params["id"],
                    "title": "Hi-Res Mix",
                    "cover_url": None,
                    "track_count": 1,
                    "creator_name": "Curator"
                },
                "tracks": [{
                    "id": "trk_1",
                    "provider_id": "netease",
                    "title": " Symphony ",
                    "artists": ["Orchestra"],
                    "album": "Live",
                    "cover_url": None,
                    "duration_ms": 300000,
                    "is_cloud": False,
                    "is_podcast": False
                }]
            }
        })
        return

    if method in ("catalog.daily_recommend", "catalog.personal_fm"):
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": [{
                "id": method,
                "provider_id": "netease",
                "title": method,
                "artists": ["NetEase"],
                "album": "Daily",
                "cover_url": None,
                "duration_ms": 180000,
                "is_cloud": False,
                "is_podcast": False
            }]
        })
        return

    if method == "catalog.cloud_tracks":
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "tracks": [{
                    "id": "cloud_1",
                    "provider_id": "netease",
                    "title": "Private Vinyl Rip",
                    "artists": ["Unknown"],
                    "album": "Cloud",
                    "cover_url": None,
                    "duration_ms": 245000,
                    "is_cloud": True,
                    "is_podcast": False
                }],
                "playlists": [],
                "total": params["limit"],
                "has_more": params["offset"] == 0
            }
        })
        return

    if method == "catalog.podcast_episodes":
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": [{
                "id": "ep_" + params["radio_id"],
                "provider_id": "netease",
                "title": "Episode 1",
                "artists": ["Host"],
                "album": "Podcast",
                "cover_url": None,
                "duration_ms": 900000,
                "is_cloud": False,
                "is_podcast": True
            }]
        })
        return

    if method == "track.scrobble":
        assert params["id"] != ""
        assert params["source_id"] != ""
        assert params["played_seconds"] > 0
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    if method == "playlist.create":
        assert params["name"] != ""
        send_obj({
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "id": "pl_created_1",
                "title": params["name"],
                "cover_url": None,
                "track_count": 0,
                "creator_name": "Audiophile",
                "description": None,
                "creator_id": 778899
            }
        })
        return

    if method == "playlist.update":
        assert params["id"] != ""
        assert params["name"] != ""
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    if method == "playlist.delete":
        assert params["id"] != ""
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    if method == "playlist.tracks_modify":
        assert params["playlist_id"] != ""
        assert len(params["track_ids"]) > 0
        send_obj({"jsonrpc": "2.0", "id": req_id, "result": {"ok": True}})
        return

    send_obj({
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": "unknown method: " + method}
    })

for raw in sys.stdin:
    stripped = raw.strip()
    if not stripped:
        continue
    t = threading.Thread(target=handle_line, args=(stripped,), daemon=True)
    t.start()
"#
}

fn build_mock_launch_config(event_log: &Path, pid_log: &Path) -> ProviderLaunchConfig {
    ProviderLaunchConfig::new("python3")
        .args(["-u", "-c", mock_sidecar_python_script()])
        .env("MOCK_EVENT_LOG", event_log.to_string_lossy().into_owned())
        .env("MOCK_PID_LOG", pid_log.to_string_lossy().into_owned())
}

#[test]
fn multiplexed_concurrent_out_of_order_responses_route_to_exact_callers() {
    let tmp = TempDirGuard::new("multiplex");
    let event_log = tmp.path().join("events.jsonl");
    let pid_log = tmp.path().join("pids.log");
    let vault = Arc::new(MemoryCredentialVault::new());
    let client = Arc::new(
        NeteaseProviderClient::new(build_mock_launch_config(&event_log, &pid_log), vault)
            .with_default_timeout(Duration::from_secs(5)),
    );

    let handshake = client.handshake().expect("initial handshake");
    assert_eq!(handshake.provider_id, NETEASE_PROVIDER_ID);
    assert!(
        handshake
            .capabilities
            .contains(&ProviderCapability::WordByWordLyric)
    );

    let delays_ms = [180_u64, 150, 120, 90, 60, 40, 20, 5];
    let mut handles = Vec::new();
    for (idx, delay_ms) in delays_ms.into_iter().enumerate() {
        let shared = Arc::clone(&client);
        let track_id = format!("delay_{delay_ms}_slot_{idx}");
        let is_cloud = idx % 2 == 0;
        handles.push(thread::spawn(move || {
            let bundle = shared
                .lyric(&track_id, is_cloud)
                .expect("concurrent lyric call");
            (track_id, is_cloud, bundle.original_lrc)
        }));
    }

    for handle in handles {
        let (track_id, is_cloud, lrc) = handle.join().expect("worker thread join");
        let expected = format!("[00:00.00]track={track_id};cloud={is_cloud}");
        assert_eq!(lrc, expected);
    }
}

#[test]
fn request_timeout_returns_promptly_without_blocking_subsequent_calls() {
    let tmp = TempDirGuard::new("timeout");
    let event_log = tmp.path().join("events.jsonl");
    let pid_log = tmp.path().join("pids.log");
    let vault = Arc::new(MemoryCredentialVault::new());
    let client = NeteaseProviderClient::new(build_mock_launch_config(&event_log, &pid_log), vault)
        .with_default_timeout(Duration::from_millis(130));

    let _ = client.handshake().expect("handshake before timeout check");

    let started = Instant::now();
    let err = client
        .lyric("delay_550_slow", false)
        .expect_err("slow call must time out");
    let elapsed = started.elapsed();

    match err {
        ProviderHostError::RequestTimeout {
            method, timeout_ms, ..
        } => {
            assert_eq!(method, "lyric.get");
            assert_eq!(timeout_ms, 130);
        }
        other => panic!("expected RequestTimeout, got {other:?}"),
    }
    assert!(elapsed < Duration::from_millis(450));

    let fast = client
        .lyric("delay_5_fast", true)
        .expect("subsequent fast call succeeds");
    assert_eq!(fast.original_lrc, "[00:00.00]track=delay_5_fast;cloud=true");

    thread::sleep(Duration::from_millis(500));

    let after_late_arrival = client
        .lyric("delay_5_after", false)
        .expect("call after stale response succeeds");
    assert_eq!(
        after_late_arrival.original_lrc,
        "[00:00.00]track=delay_5_after;cloud=false"
    );
}

#[test]
fn qr_authorized_saves_vault_and_killed_sidecar_auto_restarts_with_cookie_reinjection() {
    let tmp = TempDirGuard::new("recovery");
    let event_log = tmp.path().join("events.jsonl");
    let pid_log = tmp.path().join("pids.log");
    let vault_dir = tmp.path().join("vault");
    let platform_vault = PlatformCredentialVault::new(&vault_dir);
    let cred_path = platform_vault
        .credential_file_path(NETEASE_PROVIDER_ID)
        .expect("resolve credential path");
    let vault: Arc<dyn CredentialVault> = Arc::new(platform_vault);

    let client = NeteaseProviderClient::new(
        build_mock_launch_config(&event_log, &pid_log),
        Arc::clone(&vault),
    )
    .with_default_timeout(Duration::from_secs(5));

    let ticket = client.qr_create().expect("qr_create");
    assert_eq!(ticket.unikey, "uk_test_1");

    let waiting = client.qr_poll("uk_wait").expect("waiting poll");
    assert_eq!(waiting, QrPollState::WaitingScan);
    assert!(
        vault
            .load_secret(NETEASE_PROVIDER_ID)
            .expect("load empty vault")
            .is_none()
    );

    let authorized = client.qr_poll(&ticket.unikey).expect("authorized poll");
    let expected_cookie = "MUSIC_U=secret_session_token_999; __csrf=csrf_abc";
    assert_eq!(
        authorized,
        QrPollState::Authorized {
            cookie_snapshot: expected_cookie.to_string(),
        }
    );
    assert!(cred_path.exists());
    let raw_bytes = fs::read(&cred_path).expect("read encrypted vault file");
    let raw_lossy = String::from_utf8_lossy(&raw_bytes);
    assert!(!raw_lossy.contains("secret_session_token_999"));
    assert_eq!(
        vault
            .load_secret(NETEASE_PROVIDER_ID)
            .expect("load saved cookie")
            .as_deref(),
        Some(expected_cookie)
    );

    let first_pid = client
        .host()
        .active_pid()
        .expect("active sidecar pid before kill");
    #[cfg(windows)]
    let kill_status = Command::new("taskkill")
        .args(["/F", "/PID", &first_pid.to_string()])
        .status()
        .expect("invoke taskkill on sidecar");
    #[cfg(not(windows))]
    let kill_status = Command::new("kill")
        .args(["-9", &first_pid.to_string()])
        .status()
        .expect("invoke kill -9 on sidecar");
    assert!(kill_status.success());
    thread::sleep(Duration::from_millis(60));

    let resolved = client
        .resolve_stream("198877", AudioQualityTier::Hires, false)
        .expect("auto restart + handshake + cookie reinjection + resolve_stream");
    assert!(resolved.url.ends_with("/198877.hires.flac"));
    assert_eq!(resolved.origin_tag, SourceOriginTag::OfficialOriginal);

    let second_pid = client
        .host()
        .active_pid()
        .expect("active sidecar pid after recovery");
    assert_ne!(first_pid, second_pid);

    let status = client.auth_status().expect("auth_status on recovered host");
    assert!(status.logged_in);
    assert_eq!(status.user_id, Some(778899));

    let log_content = fs::read_to_string(&event_log).expect("read sidecar event log");
    let second_proc_events: Vec<serde_json::Value> = log_content
        .lines()
        .map(|line| serde_json::from_str::<serde_json::Value>(line).expect("parse event json"))
        .filter(|entry| entry["pid"].as_u64() == Some(u64::from(second_pid)))
        .collect();

    assert!(second_proc_events.len() >= 3);
    assert_eq!(second_proc_events[0]["method"], "provider.handshake");
    assert_eq!(second_proc_events[1]["method"], "auth.import_cookies");
    assert_eq!(
        second_proc_events[1]["params"]["cookie_snapshot"],
        expected_cookie
    );
    assert_eq!(second_proc_events[2]["method"], "track.resolve_stream");
}

#[test]
fn refresh_logout_purge_corrupted_ciphertext_and_catalog_contracts_work() {
    let tmp = TempDirGuard::new("vault_and_catalog");
    let event_log = tmp.path().join("events.jsonl");
    let pid_log = tmp.path().join("pids.log");
    let vault_dir = tmp.path().join("obf_vault");
    let obf_vault = ObfuscatedFileVault::new(&vault_dir);
    let cred_path = obf_vault
        .credential_file_path(NETEASE_PROVIDER_ID)
        .expect("cred path");
    let vault: Arc<dyn CredentialVault> = Arc::new(obf_vault.clone());

    let default_root = default_providers_root_dir();
    let default_dir = default_provider_data_dir(NETEASE_PROVIDER_ID);
    assert_eq!(default_dir, default_root.join(NETEASE_PROVIDER_ID));

    let sidecar_pid = {
        let client = NeteaseProviderClient::new(
            build_mock_launch_config(&event_log, &pid_log),
            Arc::clone(&vault),
        )
        .with_default_timeout(Duration::from_secs(5));

        client
            .import_cookies("MUSIC_U=initial_import")
            .expect("import_cookies");
        assert_eq!(
            client.export_cookies().expect("export_cookies"),
            "MUSIC_U=initial_import"
        );

        let refreshed = client.auth_refresh().expect("auth_refresh");
        assert_eq!(refreshed, "MUSIC_U=refreshed_token_2026; __csrf=csrf_new");
        assert_eq!(
            vault
                .load_secret(NETEASE_PROVIDER_ID)
                .expect("vault after refresh")
                .as_deref(),
            Some("MUSIC_U=refreshed_token_2026; __csrf=csrf_new")
        );

        let search_page = client
            .search("Mahler", SearchCategory::Track, 20, 0)
            .expect("search");
        assert_eq!(search_page.tracks[0].title, "Mahler:track");
        assert_eq!(search_page.total, 20);

        let playlists = client
            .user_playlists(Some("42"), 10, 0)
            .expect("user_playlists");
        assert_eq!(playlists[0].id, "pl_42");

        let detail = client.playlist_detail("pl_99").expect("playlist_detail");
        assert_eq!(detail.summary.id, "pl_99");
        assert_eq!(detail.tracks.len(), 1);

        assert_eq!(client.daily_recommend().expect("daily").len(), 1);
        assert_eq!(client.personal_fm().expect("fm").len(), 1);
        assert!(client.cloud_tracks(50, 0).expect("cloud").tracks[0].is_cloud);
        assert!(client.podcast_episodes("radio_7", 15, 0).expect("podcast")[0].is_podcast);
        client
            .scrobble("trk_1", "pl_99", 180)
            .expect("track.scrobble");

        let sidecar_pid_snapshot = client.host().active_pid().expect("pid before logout");
        client.auth_logout().expect("auth_logout");
        assert!(!cred_path.exists());
        assert_eq!(
            vault
                .load_secret(NETEASE_PROVIDER_ID)
                .expect("load after logout"),
            None
        );

        client.host().shutdown();
        let after_shutdown = client
            .auth_status()
            .expect_err("closed host must reject respawn");
        assert!(matches!(after_shutdown, ProviderHostError::HostShutDown));
        sidecar_pid_snapshot
    };

    thread::sleep(Duration::from_millis(80));
    let probe = Command::new("kill")
        .args(["-0", &sidecar_pid.to_string()])
        .stderr(Stdio::null())
        .status()
        .expect("probe dropped child pid");
    assert!(!probe.success());

    obf_vault
        .save_secret(NETEASE_PROVIDER_ID, "MUSIC_U=valid_before_corruption")
        .expect("save before corruption");
    fs::write(&cred_path, b"corrupted-non-authentic-ciphertext").expect("tamper vault file");
    let corrupt_err = obf_vault
        .load_secret(NETEASE_PROVIDER_ID)
        .expect_err("corrupted ciphertext must fail");
    assert!(matches!(
        corrupt_err,
        ProviderHostError::CorruptedCredential { .. }
    ));

    let mismatch_config = ProviderLaunchConfig::new("python3")
        .args(["-u", "-c", mock_sidecar_python_script()])
        .env("MOCK_PROTOCOL_VERSION", "99");
    let bad_host = StdioProviderHost::new(
        mismatch_config,
        NETEASE_PROVIDER_ID,
        Arc::new(MemoryCredentialVault::new()),
    );
    let bad_client = NeteaseProviderClient::with_host(bad_host);
    let ver_err = bad_client
        .handshake()
        .expect_err("protocol version 99 must fail");
    assert!(matches!(
        ver_err,
        ProviderHostError::ProtocolVersionMismatch {
            expected: 1,
            actual: 99
        }
    ));
}

#[test]
fn playlist_crud_contracts_route_params_and_results() {
    let tmp = TempDirGuard::new("playlist_crud");
    let event_log = tmp.path().join("events.jsonl");
    let pid_log = tmp.path().join("pids.log");
    let vault = Arc::new(MemoryCredentialVault::new());
    let client = NeteaseProviderClient::new(build_mock_launch_config(&event_log, &pid_log), vault)
        .with_default_timeout(Duration::from_secs(5));

    let created = client
        .playlist_create("Late Night Jazz", true)
        .expect("playlist_create");
    assert_eq!(created.id, "pl_created_1");
    assert_eq!(created.title, "Late Night Jazz");
    assert_eq!(created.track_count, 0);
    assert_eq!(created.creator_name.as_deref(), Some("Audiophile"));

    client
        .playlist_update("pl_created_1", "Midnight Jazz", Some("Vinyl collection"))
        .expect("playlist_update with description");
    client
        .playlist_update("pl_created_1", "Midnight Jazz", None)
        .expect("playlist_update without description");

    let track_ids = vec!["101".to_string(), "202".to_string()];
    client
        .playlist_tracks_modify("pl_created_1", &track_ids, true)
        .expect("playlist_tracks_modify add");
    client
        .playlist_tracks_modify("pl_created_1", &track_ids, false)
        .expect("playlist_tracks_modify del");

    client
        .playlist_delete("pl_created_1")
        .expect("playlist_delete");

    let log_content = fs::read_to_string(&event_log).expect("read event log");
    let events: Vec<serde_json::Value> = log_content
        .lines()
        .map(|line| serde_json::from_str::<serde_json::Value>(line).expect("parse event"))
        .collect();
    let crud_events: Vec<&serde_json::Value> = events
        .iter()
        .filter(|e| {
            matches!(
                e["method"].as_str(),
                Some(
                    "playlist.create"
                        | "playlist.update"
                        | "playlist.tracks_modify"
                        | "playlist.delete"
                )
            )
        })
        .collect();
    assert_eq!(crud_events.len(), 6);
    assert_eq!(crud_events[0]["params"]["privacy"], true);
    assert_eq!(crud_events[1]["params"]["description"], "Vinyl collection");
    assert!(crud_events[2]["params"]["description"].is_null());
    assert_eq!(crud_events[3]["params"]["add"], true);
    assert_eq!(crud_events[4]["params"]["add"], false);
    assert_eq!(crud_events[5]["params"]["id"], "pl_created_1");
}
