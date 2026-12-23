use bitaria_core::{LibraryStore, TrackSummary};

fn sample_track(provider_id: &str, id: &str, title: &str) -> TrackSummary {
    TrackSummary {
        id: id.to_string(),
        provider_id: provider_id.to_string(),
        title: title.to_string(),
        artists: vec!["YOASOBI".to_string()],
        artist_ids: vec!["a1".to_string()],
        album: "THE BOOK".to_string(),
        album_id: Some("alb1".to_string()),
        cover_url: None,
        duration_ms: Some(261_000),
        is_cloud: false,
        is_podcast: false,
        requires_vip: false,
    }
}

#[test]
fn library_store_persists_wal_cross_source_playlists_and_providers() {
    let dir = std::env::temp_dir().join(format!("bitaria-libstore-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let db_path = dir.join("library.db");

    {
        let store = LibraryStore::open(&db_path).expect("open library.db");
        assert_eq!(store.schema_version().expect("schema version"), 1);
        assert_eq!(
            store.journal_mode().expect("journal mode").to_lowercase(),
            "wal"
        );

        store
            .upsert_provider("netease", "NetEase Cloud Music", true, true)
            .expect("upsert netease");
        store
            .upsert_provider("subsonic", "Navidrome NAS", false, true)
            .expect("upsert subsonic");

        let providers = store.list_providers().expect("list providers");
        assert_eq!(providers.len(), 2);
        assert!(providers[0].is_primary);
        assert_eq!(providers[0].provider_id, "netease");

        store
            .create_playlist("pl-mix-1", "Mixed Hi-Res", Some("All sources"), None)
            .expect("create playlist");
        let t1 = sample_track("netease", "186016", "Track NCM");
        let t2 = sample_track("subsonic", "tr-9001", "Track NAS");
        store
            .set_playlist_tracks("pl-mix-1", &[t1.clone(), t2.clone()])
            .expect("set playlist tracks");

        let fetched = store.get_playlist_tracks("pl-mix-1").expect("get tracks");
        assert_eq!(fetched.len(), 2);
        assert_eq!(fetched[0].provider_id, "netease");
        assert_eq!(fetched[1].provider_id, "subsonic");
    }

    {
        let reopened = LibraryStore::open(&db_path).expect("reopen library.db");
        let lists = reopened.list_playlists().expect("list playlists");
        assert_eq!(lists.len(), 1);
        assert_eq!(lists[0].track_count, 2);
        let track = reopened
            .get_track("subsonic:tr-9001")
            .expect("get track")
            .expect("track exists");
        assert_eq!(track.title, "Track NAS");
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn plugin_kv_and_track_links_enforce_strict_isolation_and_ttl() {
    let store = LibraryStore::open_in_memory().expect("open in-memory db");

    store
        .plugin_kv_set("plugin.dedup", "cache", "k1", r#"{"hit":true}"#, Some(1000))
        .expect("set kv plugin a");
    store
        .plugin_kv_set("plugin.other", "cache", "k1", r#"{"hit":false}"#, None)
        .expect("set kv plugin b");

    assert_eq!(
        store
            .plugin_kv_get("plugin.dedup", "cache", "k1")
            .expect("get a")
            .as_deref(),
        Some(r#"{"hit":true}"#)
    );
    assert_eq!(
        store
            .plugin_kv_get("plugin.other", "cache", "k1")
            .expect("get b")
            .as_deref(),
        Some(r#"{"hit":false}"#)
    );

    let expired_val = store
        .plugin_kv_get_at("plugin.dedup", "cache", "k1", i64::MAX)
        .expect("expired read");
    assert!(expired_val.is_none());
    assert!(
        store
            .plugin_kv_get_at("plugin.other", "cache", "k1", i64::MAX)
            .expect("non-expiring read")
            .is_some()
    );

    store
        .plugin_link_upsert("plugin.dedup", "grp:1", "local:fl1", "primary", 100.0)
        .expect("link 1");
    store
        .plugin_link_upsert("plugin.dedup", "grp:1", "netease:186016", "alternate", 80.0)
        .expect("link 2");
    store
        .plugin_link_upsert("plugin.other", "grp:1", "qq:001", "primary", 99.0)
        .expect("link other");

    let dedup_group = store
        .plugin_links_by_group("plugin.dedup", "grp:1")
        .expect("links by group");
    assert_eq!(dedup_group.len(), 2);
    assert_eq!(dedup_group[0].track_key, "local:fl1");
    assert_eq!(dedup_group[1].track_key, "netease:186016");

    let by_track = store
        .plugin_links_by_track("plugin.dedup", "netease:186016")
        .expect("links by track");
    assert_eq!(by_track.len(), 1);
    assert_eq!(by_track[0].group_key, "grp:1");

    assert_eq!(
        store
            .plugin_link_delete_group("plugin.dedup", "grp:1")
            .expect("delete group"),
        2
    );
    assert_eq!(
        store
            .plugin_links_by_group("plugin.other", "grp:1")
            .expect("other unaffected")
            .len(),
        1
    );
}
