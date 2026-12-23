use std::collections::HashMap;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use bitaria_core::{DisplayTrackItem, HookPipeline, TrackHookPlugin, TrackSummary};

fn sample_track(provider_id: &str, id: &str, title: &str) -> TrackSummary {
    TrackSummary {
        id: id.to_string(),
        provider_id: provider_id.to_string(),
        title: title.to_string(),
        artists: vec!["ZUTOMAYO".to_string()],
        artist_ids: vec![],
        album: "Gusare".to_string(),
        album_id: None,
        cover_url: None,
        duration_ms: Some(258_000),
        is_cloud: false,
        is_podcast: false,
        requires_vip: false,
    }
}

struct DedupHook;
impl TrackHookPlugin for DedupHook {
    fn plugin_id(&self) -> &str {
        "example.dedup"
    }

    fn priority(&self) -> i32 {
        10
    }

    fn on_search_results(
        &self,
        _keywords: &str,
        items: Vec<DisplayTrackItem>,
    ) -> Result<Vec<DisplayTrackItem>, String> {
        let mut grouped: HashMap<String, Vec<TrackSummary>> = HashMap::new();
        let mut order: Vec<String> = Vec::new();
        for item in items {
            let key = item.primary.title.to_ascii_lowercase();
            if !grouped.contains_key(&key) {
                order.push(key.clone());
            }
            grouped.entry(key).or_default().push(item.primary);
        }
        let mut out = Vec::new();
        for key in order {
            let mut list = grouped.remove(&key).unwrap_or_default();
            if !list.is_empty() {
                let primary = list.remove(0);
                out.push(DisplayTrackItem {
                    primary,
                    alternates: list,
                    badges: vec!["dedup".to_string()],
                });
            }
        }
        Ok(out)
    }
}

struct PreferLocalHook;
impl TrackHookPlugin for PreferLocalHook {
    fn plugin_id(&self) -> &str {
        "example.prefer_local"
    }

    fn priority(&self) -> i32 {
        20
    }

    fn on_before_play_resolve(
        &self,
        track: &TrackSummary,
        alternates: &[TrackSummary],
    ) -> Result<Option<TrackSummary>, String> {
        if track.provider_id == "local" {
            return Ok(None);
        }
        Ok(alternates
            .iter()
            .find(|a| a.provider_id == "local")
            .cloned())
    }

    fn on_play_fallback(
        &self,
        track: &TrackSummary,
        _error_msg: &str,
    ) -> Result<Option<TrackSummary>, String> {
        Ok(Some(sample_track("subsonic", "fb-1", &track.title)))
    }
}

struct SlowHangingHook;
impl TrackHookPlugin for SlowHangingHook {
    fn plugin_id(&self) -> &str {
        "bad.slow"
    }

    fn priority(&self) -> i32 {
        15
    }

    fn on_search_results(
        &self,
        _keywords: &str,
        items: Vec<DisplayTrackItem>,
    ) -> Result<Vec<DisplayTrackItem>, String> {
        thread::sleep(Duration::from_millis(450));
        Ok(items)
    }
}

struct PanicHook;
impl TrackHookPlugin for PanicHook {
    fn plugin_id(&self) -> &str {
        "bad.panic"
    }

    fn priority(&self) -> i32 {
        16
    }

    fn on_search_results(
        &self,
        _keywords: &str,
        _items: Vec<DisplayTrackItem>,
    ) -> Result<Vec<DisplayTrackItem>, String> {
        panic!("boom")
    }
}

#[test]
fn pipeline_chains_by_priority_folds_alternates_and_recovers_from_timeout_and_panic() {
    let pipeline = HookPipeline::new(Duration::from_millis(80), Duration::from_millis(300));
    pipeline.register(Arc::new(PreferLocalHook));
    pipeline.register(Arc::new(SlowHangingHook));
    pipeline.register(Arc::new(PanicHook));
    pipeline.register(Arc::new(DedupHook));

    let raw = vec![
        sample_track("netease", "186016", "Usojanai"),
        sample_track("local", "fl-1", "Usojanai"),
        sample_track("qq", "0039", "Usojanai"),
    ];

    let (items, warnings) = pipeline.run_search_results("Usojanai", raw);
    assert_eq!(items.len(), 1);
    assert_eq!(items[0].primary.provider_id, "netease");
    assert_eq!(items[0].alternates.len(), 2);
    assert_eq!(warnings.len(), 2);

    let (resolved, warn2) =
        pipeline.run_before_play_resolve(&items[0].primary, &items[0].alternates);
    assert!(warn2.is_empty());
    assert_eq!(resolved.provider_id, "local");

    let (fallback, warn3) = pipeline.run_play_fallback(&items[0].primary, "HTTP 403");
    assert!(warn3.is_empty());
    assert_eq!(fallback.expect("fallback track").provider_id, "subsonic");
}
