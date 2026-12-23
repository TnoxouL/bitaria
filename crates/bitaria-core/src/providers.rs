use std::sync::Arc;

use bitaria_protocol::{DisplayTrackItem, SearchCategory, SearchPage};
use bitaria_provider::{AudioSourceProvider, ProviderRegistry};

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
