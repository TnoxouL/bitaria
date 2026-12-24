use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use bitaria_protocol::{
    AuthSessionStatus, DisplayTrackItem, PlaylistDetail, PlaylistSummary, ProviderCapabilities,
    QrLoginTicket, QrPollState, SearchCategory, SearchPage, TrackSummary, parse_resource_key,
};
use bitaria_provider::{
    AudioSourceProvider, NETEASE_PROVIDER_ID, NeteaseProviderClient, ProviderLaunchConfig,
    ProviderRegistry,
};

use crate::config::resolve_installed_netease_bridge_bin;
use crate::core::BitAriaCore;
use crate::error::CoreError;
use crate::hooks::HookPipeline;

pub const MERGED_LIKED_PLAYLIST_ID: &str = "bitaria:merged-liked";

fn is_liked_playlist(pl: &PlaylistSummary, index_in_provider: usize) -> bool {
    let t = pl.title.trim();
    t.contains("我喜欢")
        || t.contains("喜欢的音乐")
        || (pl.provider_id == NETEASE_PROVIDER_ID && index_in_provider == 0)
}

impl BitAriaCore {
    pub fn provider_registry(&self) -> &Arc<ProviderRegistry> {
        &self.inner.registry
    }

    pub fn hook_pipeline(&self) -> &Arc<HookPipeline> {
        &self.inner.hooks
    }

    pub fn installed_netease_bridge_path(&self) -> Option<PathBuf> {
        if let Some(found) = resolve_installed_netease_bridge_bin() {
            return Some(found);
        }
        if self.inner.netease_launch.program.is_file() {
            return Some(self.inner.netease_launch.program.clone());
        }
        None
    }

    pub fn set_netease_enabled(&self, enabled: bool) -> Result<(), CoreError> {
        if enabled {
            let mut slot = self
                .inner
                .netease_client
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            let client = if let Some(existing) = slot.as_ref() {
                Arc::clone(existing)
            } else {
                let launch = if let Some(found) = resolve_installed_netease_bridge_bin() {
                    ProviderLaunchConfig::new(found)
                } else if self.inner.netease_launch.program.is_file() {
                    self.inner.netease_launch.clone()
                } else {
                    return Err(CoreError::Storage(
                        "尚未安装网易云音源插件包（bitaria-ncm-bridge），请先安装该声源插件"
                            .to_string(),
                    ));
                };
                let created = Arc::new(
                    NeteaseProviderClient::new(launch, Arc::clone(&self.inner.provider_vault))
                        .with_default_timeout(self.inner.provider_timeout),
                );
                *slot = Some(Arc::clone(&created));
                created
            };
            drop(slot);
            self.inner
                .registry
                .register(client as Arc<dyn AudioSourceProvider>)?;
        } else {
            let _ = self.inner.registry.unregister(NETEASE_PROVIDER_ID);
            if let Some(old) = self
                .inner
                .netease_client
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .take()
            {
                old.host().shutdown();
            }
        }
        Ok(())
    }

    pub fn provider_qr_create(&self, provider_id: &str) -> Result<QrLoginTicket, CoreError> {
        Ok(self.inner.registry.qr_create(provider_id)?)
    }

    pub fn provider_qr_poll(
        &self,
        provider_id: &str,
        unikey: &str,
    ) -> Result<QrPollState, CoreError> {
        Ok(self.inner.registry.qr_poll(provider_id, unikey)?)
    }

    pub fn provider_auth_status(&self, provider_id: &str) -> Result<AuthSessionStatus, CoreError> {
        Ok(self.inner.registry.auth_status(provider_id)?)
    }

    pub fn provider_auth_logout(&self, provider_id: &str) -> Result<(), CoreError> {
        Ok(self.inner.registry.auth_logout(provider_id)?)
    }

    pub fn provider_import_cookies(
        &self,
        provider_id: &str,
        cookie_snapshot: &str,
    ) -> Result<(), CoreError> {
        Ok(self
            .inner
            .registry
            .import_cookies(provider_id, cookie_snapshot)?)
    }

    pub fn provider_capabilities(&self, provider_id: &str) -> ProviderCapabilities {
        self.inner.registry.capabilities(provider_id)
    }

    pub fn first_provider_with_capability<F>(&self, predicate: F) -> Option<String>
    where
        F: Fn(&ProviderCapabilities) -> bool,
    {
        self.ordered_provider_ids()
            .into_iter()
            .find(|pid| predicate(&self.inner.registry.capabilities(pid)))
    }

    pub fn provider_invoke_extension(
        &self,
        provider_id: &str,
        action: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, CoreError> {
        Ok(self
            .inner
            .registry
            .invoke_extension(provider_id, action, params)?)
    }

    pub fn search_display_tracks(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> (Vec<DisplayTrackItem>, Vec<String>) {
        let page = self
            .inner
            .registry
            .search_all(keywords, category, limit, offset);
        self.inner.hooks.run_search_results(keywords, page.tracks)
    }

    pub fn register_provider(
        &self,
        provider: Arc<dyn AudioSourceProvider>,
    ) -> Result<(), CoreError> {
        self.inner.registry.register(provider)?;
        Ok(())
    }

    pub fn unregister_provider(&self, provider_id: &str) -> bool {
        self.inner.registry.unregister(provider_id).is_some()
    }

    pub fn list_provider_ids(&self) -> Vec<String> {
        self.inner.registry.list_ids()
    }

    pub fn primary_provider_id(&self) -> Option<String> {
        self.inner.registry.primary_id()
    }

    pub fn set_primary_provider(&self, provider_id: &str) -> Result<(), CoreError> {
        self.inner.registry.set_primary(provider_id)?;
        Ok(())
    }

    pub fn search_across_providers(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> SearchPage {
        self.inner
            .registry
            .search_all(keywords, category, limit, offset)
    }

    fn ordered_provider_ids(&self) -> Vec<String> {
        let mut ids = self.inner.registry.list_ids();
        if let Some(primary) = self.inner.registry.primary_id()
            && let Some(pos) = ids.iter().position(|id| id == &primary)
        {
            let p = ids.remove(pos);
            ids.insert(0, p);
        }
        ids
    }

    pub fn aggregated_user_playlists(
        &self,
        uid: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, CoreError> {
        let provider_ids = self.ordered_provider_ids();
        if provider_ids.is_empty() {
            return Ok(Vec::new());
        }
        let mut liked_entries: Vec<PlaylistSummary> = Vec::new();
        let mut other_entries: Vec<PlaylistSummary> = Vec::new();

        for pid in provider_ids {
            let Ok(provider) = self.inner.registry.get(&pid) else {
                continue;
            };
            let target_uid = if pid == NETEASE_PROVIDER_ID {
                uid
            } else {
                None
            };
            let Ok(list) = provider.user_playlists(target_uid, limit, offset) else {
                continue;
            };
            let mut found_liked = false;
            for (idx, pl) in list.into_iter().enumerate() {
                if !found_liked && is_liked_playlist(&pl, idx) {
                    found_liked = true;
                    liked_entries.push(pl);
                } else {
                    other_entries.push(pl);
                }
            }
        }

        let mut out = Vec::with_capacity(liked_entries.len() + other_entries.len());
        if liked_entries.len() >= 2 {
            let first = &liked_entries[0];
            let total_tracks: u32 = liked_entries
                .iter()
                .map(|p| p.track_count)
                .fold(0u32, u32::saturating_add);
            out.push(PlaylistSummary {
                id: MERGED_LIKED_PLAYLIST_ID.to_string(),
                provider_id: "merged".to_string(),
                title: "我喜欢的音乐".to_string(),
                cover_url: liked_entries.iter().find_map(|p| p.cover_url.clone()),
                track_count: total_tracks,
                creator_name: Some("跨平台合并".to_string()),
                description: Some("已自动合并所有已启用音源的我喜欢红心曲目".to_string()),
                creator_id: first.creator_id,
            });
        } else {
            out.extend(liked_entries);
        }
        out.extend(other_entries);
        Ok(out)
    }

    pub fn routed_playlist_detail(&self, id: &str) -> Result<PlaylistDetail, CoreError> {
        if id.trim() == MERGED_LIKED_PLAYLIST_ID {
            let provider_ids = self.ordered_provider_ids();
            let mut tracks: Vec<TrackSummary> = Vec::new();
            let mut seen: HashSet<(String, String)> = HashSet::new();
            let mut cover_url: Option<String> = None;
            let mut creator_id: Option<i64> = None;

            for pid in provider_ids {
                let Ok(provider) = self.inner.registry.get(&pid) else {
                    continue;
                };
                let Ok(list) = provider.user_playlists(None, 20, 0) else {
                    continue;
                };
                let liked_pl = list
                    .into_iter()
                    .enumerate()
                    .find(|(idx, pl)| is_liked_playlist(pl, *idx))
                    .map(|(_, pl)| pl);
                let Some(pl) = liked_pl else {
                    continue;
                };
                if cover_url.is_none() {
                    cover_url = pl.cover_url.clone();
                }
                if creator_id.is_none() {
                    creator_id = pl.creator_id;
                }
                if let Ok(detail) = provider.playlist_detail(&pl.id) {
                    for track in detail.tracks {
                        let key = (track.provider_id.clone(), track.id.clone());
                        if seen.insert(key) {
                            tracks.push(track);
                        }
                    }
                }
            }

            return Ok(PlaylistDetail {
                summary: PlaylistSummary {
                    id: MERGED_LIKED_PLAYLIST_ID.to_string(),
                    provider_id: "merged".to_string(),
                    title: "我喜欢的音乐".to_string(),
                    cover_url,
                    track_count: tracks.len() as u32,
                    creator_name: Some("跨平台合并".to_string()),
                    description: Some("已自动合并所有已启用音源的我喜欢红心曲目".to_string()),
                    creator_id,
                },
                tracks,
            });
        }

        let (pid, raw_id) = parse_resource_key(id);
        let provider = self.inner.registry.get(&pid)?;
        if pid == NETEASE_PROVIDER_ID {
            Ok(provider.playlist_detail(&raw_id)?)
        } else {
            Ok(provider.playlist_detail(id)?)
        }
    }
}
