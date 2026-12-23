use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, RwLock, mpsc};
use std::thread;
use std::time::Duration;

use bitaria_protocol::{DisplayTrackItem, TrackSummary};

pub const DEFAULT_LIST_HOOK_TIMEOUT_MS: u64 = 300;
pub const DEFAULT_FALLBACK_HOOK_TIMEOUT_MS: u64 = 5_000;

pub trait TrackHookPlugin: Send + Sync {
    fn plugin_id(&self) -> &str;

    fn priority(&self) -> i32 {
        100
    }

    fn on_search_results(
        &self,
        _keywords: &str,
        items: Vec<DisplayTrackItem>,
    ) -> Result<Vec<DisplayTrackItem>, String> {
        Ok(items)
    }

    fn on_playlist_tracks(
        &self,
        _playlist_key: &str,
        items: Vec<DisplayTrackItem>,
    ) -> Result<Vec<DisplayTrackItem>, String> {
        Ok(items)
    }

    fn on_before_play_resolve(
        &self,
        _track: &TrackSummary,
        _alternates: &[TrackSummary],
    ) -> Result<Option<TrackSummary>, String> {
        Ok(None)
    }

    fn on_play_fallback(
        &self,
        _track: &TrackSummary,
        _error_msg: &str,
    ) -> Result<Option<TrackSummary>, String> {
        Ok(None)
    }
}

#[derive(Clone)]
struct RegisteredHook {
    plugin: Arc<dyn TrackHookPlugin>,
    priority: i32,
    enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HookPluginDescriptor {
    pub plugin_id: String,
    pub priority: i32,
    pub enabled: bool,
}

pub struct HookPipeline {
    hooks: RwLock<Vec<RegisteredHook>>,
    list_timeout: Duration,
    fallback_timeout: Duration,
}

impl Default for HookPipeline {
    fn default() -> Self {
        Self::new(
            Duration::from_millis(DEFAULT_LIST_HOOK_TIMEOUT_MS),
            Duration::from_millis(DEFAULT_FALLBACK_HOOK_TIMEOUT_MS),
        )
    }
}

impl HookPipeline {
    pub fn new(list_timeout: Duration, fallback_timeout: Duration) -> Self {
        Self {
            hooks: RwLock::new(Vec::new()),
            list_timeout,
            fallback_timeout,
        }
    }

    pub fn register(&self, plugin: Arc<dyn TrackHookPlugin>) {
        let id = plugin.plugin_id().to_string();
        let priority = plugin.priority();
        let mut guard = self.hooks.write().unwrap_or_else(|p| p.into_inner());
        guard.retain(|h| h.plugin.plugin_id() != id);
        guard.push(RegisteredHook {
            plugin,
            priority,
            enabled: true,
        });
        guard.sort_by(|a, b| {
            a.priority
                .cmp(&b.priority)
                .then_with(|| a.plugin.plugin_id().cmp(b.plugin.plugin_id()))
        });
    }

    pub fn unregister(&self, plugin_id: &str) -> bool {
        let mut guard = self.hooks.write().unwrap_or_else(|p| p.into_inner());
        let before = guard.len();
        guard.retain(|h| h.plugin.plugin_id() != plugin_id);
        guard.len() != before
    }

    pub fn set_enabled(&self, plugin_id: &str, enabled: bool) -> bool {
        let mut guard = self.hooks.write().unwrap_or_else(|p| p.into_inner());
        if let Some(entry) = guard.iter_mut().find(|h| h.plugin.plugin_id() == plugin_id) {
            entry.enabled = enabled;
            return true;
        }
        false
    }

    pub fn set_priority(&self, plugin_id: &str, priority: i32) -> bool {
        let mut guard = self.hooks.write().unwrap_or_else(|p| p.into_inner());
        let mut found = false;
        for entry in guard.iter_mut() {
            if entry.plugin.plugin_id() == plugin_id {
                entry.priority = priority;
                found = true;
            }
        }
        if found {
            guard.sort_by(|a, b| {
                a.priority
                    .cmp(&b.priority)
                    .then_with(|| a.plugin.plugin_id().cmp(b.plugin.plugin_id()))
            });
        }
        found
    }

    pub fn list_plugins(&self) -> Vec<HookPluginDescriptor> {
        self.hooks
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .iter()
            .map(|h| HookPluginDescriptor {
                plugin_id: h.plugin.plugin_id().to_string(),
                priority: h.priority,
                enabled: h.enabled,
            })
            .collect()
    }

    fn active_plugins(&self) -> Vec<Arc<dyn TrackHookPlugin>> {
        self.hooks
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .iter()
            .filter(|h| h.enabled)
            .map(|h| Arc::clone(&h.plugin))
            .collect()
    }

    pub fn run_search_results(
        &self,
        keywords: &str,
        raw_tracks: Vec<TrackSummary>,
    ) -> (Vec<DisplayTrackItem>, Vec<String>) {
        let initial: Vec<DisplayTrackItem> = raw_tracks
            .into_iter()
            .map(DisplayTrackItem::single)
            .collect();
        self.run_list_stage(initial, self.list_timeout, |plugin, cur| {
            let kw = keywords.to_string();
            move || plugin.on_search_results(&kw, cur)
        })
    }

    pub fn run_playlist_tracks(
        &self,
        playlist_key: &str,
        raw_tracks: Vec<TrackSummary>,
    ) -> (Vec<DisplayTrackItem>, Vec<String>) {
        let initial: Vec<DisplayTrackItem> = raw_tracks
            .into_iter()
            .map(DisplayTrackItem::single)
            .collect();
        self.run_list_stage(initial, self.list_timeout, |plugin, cur| {
            let pk = playlist_key.to_string();
            move || plugin.on_playlist_tracks(&pk, cur)
        })
    }

    pub fn run_before_play_resolve(
        &self,
        track: &TrackSummary,
        alternates: &[TrackSummary],
    ) -> (TrackSummary, Vec<String>) {
        let mut current = track.clone();
        let mut warnings = Vec::new();
        for plugin in self.active_plugins() {
            let pid = plugin.plugin_id().to_string();
            let cur_clone = current.clone();
            let alt_clone = alternates.to_vec();
            match run_with_timeout(self.list_timeout, move || {
                plugin.on_before_play_resolve(&cur_clone, &alt_clone)
            }) {
                Ok(Some(chosen)) => current = chosen,
                Ok(None) => {}
                Err(reason) => warnings.push(format!("hook {pid} skipped: {reason}")),
            }
        }
        (current, warnings)
    }

    pub fn run_play_fallback(
        &self,
        track: &TrackSummary,
        error_msg: &str,
    ) -> (Option<TrackSummary>, Vec<String>) {
        let mut warnings = Vec::new();
        for plugin in self.active_plugins() {
            let pid = plugin.plugin_id().to_string();
            let t_clone = track.clone();
            let err_clone = error_msg.to_string();
            match run_with_timeout(self.fallback_timeout, move || {
                plugin.on_play_fallback(&t_clone, &err_clone)
            }) {
                Ok(Some(replacement)) => return (Some(replacement), warnings),
                Ok(None) => {}
                Err(reason) => warnings.push(format!("fallback hook {pid} skipped: {reason}")),
            }
        }
        (None, warnings)
    }

    fn run_list_stage<F, G>(
        &self,
        mut items: Vec<DisplayTrackItem>,
        timeout: Duration,
        make_call: F,
    ) -> (Vec<DisplayTrackItem>, Vec<String>)
    where
        F: Fn(Arc<dyn TrackHookPlugin>, Vec<DisplayTrackItem>) -> G,
        G: FnOnce() -> Result<Vec<DisplayTrackItem>, String> + Send + 'static,
    {
        let mut warnings = Vec::new();
        for plugin in self.active_plugins() {
            let pid = plugin.plugin_id().to_string();
            let call = make_call(plugin, items.clone());
            match run_with_timeout(timeout, call) {
                Ok(next) => items = next,
                Err(reason) => warnings.push(format!("hook {pid} skipped: {reason}")),
            }
        }
        (items, warnings)
    }
}

fn run_with_timeout<T, F>(timeout: Duration, work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let (tx, rx) = mpsc::channel();
    let _ = thread::Builder::new()
        .name("bitaria-hook-exec".to_string())
        .spawn(move || {
            let outcome = match catch_unwind(AssertUnwindSafe(work)) {
                Ok(res) => res,
                Err(_) => Err("plugin panicked".to_string()),
            };
            let _ = tx.send(outcome);
        });
    match rx.recv_timeout(timeout) {
        Ok(res) => res,
        Err(mpsc::RecvTimeoutError::Timeout) => {
            Err(format!("timed out after {}ms", timeout.as_millis()))
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => Err("hook worker disconnected".to_string()),
    }
}
