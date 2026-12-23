use std::path::PathBuf;
use std::sync::Arc;

use bitaria_protocol::{AudioQualityTier, QrPollState, SearchCategory};
use bitaria_provider::{
    AudioSourceProvider, CredentialVault, MemoryCredentialVault, MemorySandboxStorage,
    NeteaseProviderClient, ProviderLaunchConfig, ProviderRegistry, QQ_MUSIC_PROVIDER_ID,
    SandboxStorageBridge, create_builtin_qq_provider,
};

#[test]
#[ignore]
fn headless_live_qq_unlogged_and_logged_matrix() {
    let vault: Arc<dyn CredentialVault> = Arc::new(MemoryCredentialVault::default());
    let storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
    let qq = create_builtin_qq_provider(Arc::clone(&vault), Arc::clone(&storage))
        .expect("init qq sandbox");

    let status_before = qq.auth_status().expect("auth_status unlogged");
    assert!(!status_before.logged_in, "should start logged out");
    println!("[QQ 未登录] auth_status = {:?}", status_before);

    let ticket = qq.qr_create().expect("qr_create");
    assert!(ticket.qr_url.starts_with("data:image/png;base64,"));
    assert!(!ticket.unikey.is_empty());
    let poll = qq.qr_poll(&ticket.unikey).expect("qr_poll");
    println!(
        "[QQ 二维码] qr_create ok (len={}), qr_poll = {:?}",
        ticket.qr_url.len(),
        poll
    );
    assert!(matches!(poll, QrPollState::WaitingScan));

    let page = qq
        .search("周杰伦", SearchCategory::Track, 8, 0)
        .expect("qq search unlogged");
    println!(
        "[QQ 未登录搜索] 周杰伦 -> {} 条 (total={})",
        page.tracks.len(),
        page.total
    );
    assert!(!page.tracks.is_empty(), "qq search should return tracks");

    let mut playable_count = 0usize;
    for track in page.tracks.iter().take(5) {
        match qq.resolve_stream(&track.id, AudioQualityTier::Lossless, true) {
            Ok(stream) => {
                playable_count += 1;
                println!(
                    "  [可播] {} ({}) -> {} ({:?})",
                    track.title,
                    track.id,
                    &stream.url[..stream.url.len().min(72)],
                    stream.container_hint
                );
            }
            Err(err) => {
                println!("  [受限] {} ({}) -> {}", track.title, track.id, err);
            }
        }
    }

    let first = &page.tracks[0];
    let vip_count = page.tracks.iter().filter(|t| t.requires_vip).count();
    println!(
        "[QQ VIP 标识] 周杰伦前 {} 首中 requires_vip=true 有 {} 首",
        page.tracks.len(),
        vip_count
    );
    assert!(
        vip_count > 0,
        "expected Jay Chou tracks to report requires_vip=true"
    );

    let pl_detail = qq
        .playlist_detail("qqmusic:7382629476")
        .expect("qq playlist_detail");
    println!(
        "[QQ 歌单详情] {} -> {} 首曲目",
        pl_detail.summary.title,
        pl_detail.tracks.len()
    );
    assert!(
        !pl_detail.tracks.is_empty(),
        "qq playlist_detail should return tracks"
    );

    let lyric = qq.get_lyric(&first.id, false).expect("qq lyric");
    println!(
        "[QQ 歌词] {} -> lrc_len={}, has_tlyric={}",
        first.title,
        lyric.original_lrc.len(),
        lyric.translated_lrc.is_some()
    );

    let free_page = qq
        .search("沧海一声笑", SearchCategory::Track, 5, 0)
        .expect("qq search free");
    for track in free_page.tracks.iter().take(5) {
        if let Ok(stream) = qq.resolve_stream(&track.id, AudioQualityTier::Standard, true) {
            playable_count += 1;
            println!(
                "  [免费/试听可播] {} ({}) -> {}",
                track.title,
                track.id,
                &stream.url[..stream.url.len().min(72)]
            );
            break;
        }
    }
    println!("[QQ 未登录可播数] playable_count = {playable_count}");

    qq.import_cookies("uin=10001; qm_keyst=invalid_demo_key; p_skey=demo")
        .expect("import cookies");
    let status_logged = qq.auth_status().expect("auth_status logged");
    assert!(status_logged.logged_in);
    println!("[QQ 模拟登录态] auth_status = {:?}", status_logged);
    let logged_search = qq
        .search("晴天", SearchCategory::Track, 3, 0)
        .expect("qq search logged");
    assert!(!logged_search.tracks.is_empty());
    let _ = qq.resolve_stream(
        &logged_search.tracks[0].id,
        AudioQualityTier::Lossless,
        true,
    );

    qq.auth_logout().expect("logout");
    assert!(!qq.auth_status().expect("after logout").logged_in);

    let registry = ProviderRegistry::new();
    registry
        .register(Arc::new(qq))
        .expect("register qq in registry");
    let agg = registry.search_all("晴天", SearchCategory::Track, 3, 0);
    assert!(!agg.tracks.is_empty());
    registry.unregister(QQ_MUSIC_PROVIDER_ID);
    let empty = registry.search_all("晴天", SearchCategory::Track, 3, 0);
    assert!(
        empty.tracks.is_empty(),
        "pure local mode must return empty online search"
    );
    println!("[纯本地降级] 全部在线音源注销后在线搜索返回 0 条，验证通过");
}

#[test]
#[ignore]
fn headless_live_netease_unlogged_and_dual_source_matrix() {
    let sidecar_bin = PathBuf::from("/tmp/bitaria-ncm-bridge-test");
    if !sidecar_bin.is_file() {
        panic!("missing sidecar binary at {}", sidecar_bin.display());
    }
    let vault: Arc<dyn CredentialVault> = Arc::new(MemoryCredentialVault::default());
    let launch = ProviderLaunchConfig::new(sidecar_bin);
    let netease = Arc::new(NeteaseProviderClient::new(launch, Arc::clone(&vault)));

    let auth = netease.auth_status().expect("netease auth_status");
    assert!(!auth.logged_in, "blank vault should be unlogged");
    println!("[网易云未登录] auth_status = {:?}", auth);

    match netease.search("晴天", SearchCategory::Track, 5, 0) {
        Ok(search) => {
            println!(
                "[网易云未登录搜索] 晴天 -> {} 条 (total={})",
                search.tracks.len(),
                search.total
            );
            for t in search.tracks.iter().take(2) {
                match netease.resolve_stream(&t.id, AudioQualityTier::Standard, true) {
                    Ok(s) => println!(
                        "  [网易云可播] {} ({}) -> {:?}",
                        t.title, t.id, s.origin_tag
                    ),
                    Err(err) => println!("  [网易云受限] {} ({}) -> {}", t.title, t.id, err),
                }
            }
            if let Some(first) = search.tracks.first()
                && let Ok(lyric) = netease.lyric(&first.id, false)
            {
                println!("[网易云歌词] lrc_len={}", lyric.original_lrc.len());
            }
        }
        Err(err) => {
            println!("[网易云未登录搜索受风控/需登录] {err}");
        }
    }

    let qq_storage: Arc<dyn SandboxStorageBridge> = Arc::new(MemorySandboxStorage::default());
    let qq = Arc::new(
        create_builtin_qq_provider(Arc::new(MemoryCredentialVault::default()), qq_storage)
            .expect("qq sandbox"),
    );
    let registry = ProviderRegistry::new();
    registry.register(netease.clone()).expect("reg ne");
    registry.register(qq).expect("reg qq");
    let dual = registry.search_all("晴天", SearchCategory::Track, 3, 0);
    let ne_cnt = dual
        .tracks
        .iter()
        .filter(|t| t.provider_id == "netease")
        .count();
    let qq_cnt = dual
        .tracks
        .iter()
        .filter(|t| t.provider_id == "qqmusic")
        .count();
    println!(
        "[双源聚合搜索] 网易云={ne_cnt} 条, QQ音乐={qq_cnt} 条 (网易云受限时 QQ 音乐仍兜底返回)"
    );
    assert!(
        qq_cnt > 0,
        "QQ Music supplement should remain available even when NetEase is unlogged"
    );
    netease.host().shutdown();
}
