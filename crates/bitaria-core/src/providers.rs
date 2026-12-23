use std::sync::Arc;

use bitaria_protocol::{
    AuthSessionStatus, DisplayTrackItem, QrLoginTicket, QrPollState, SearchCategory, SearchPage,
};
use bitaria_provider::{AudioSourceProvider, NETEASE_PROVIDER_ID, ProviderRegistry};

use crate::core::BitAriaCore;
use crate::error::CoreError;
use crate::hooks::HookPipeline;

impl BitAriaCore {
    pub fn provider_registry(&self) -> &Arc<ProviderRegistry> {
        &self.inner.registry
    }

    pub fn hook_pipeline(&self) -> &Arc<HookPipeline> {
        &self.inner.hooks
    }

    pub fn set_netease_enabled(&self, enabled: bool) -> Result<(), CoreError> {
        if enabled {
            let netease: Arc<dyn AudioSourceProvider> = self.inner.provider.clone();
            self.inner.registry.register(netease)?;
        } else {
            let _ = self.inner.registry.unregister(NETEASE_PROVIDER_ID);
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
}
