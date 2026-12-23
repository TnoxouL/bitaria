use bitaria_dsp::{builtin_dsp_presets, parse_autoeq_text};
use bitaria_protocol::{AutoEqImportResult, DspConfig, DspPreset};

use crate::core::BitAriaCore;
use crate::error::CoreError;
use crate::playback_flow::current_unix_ms;
use crate::preferences::save_preferences;
use crate::queue::CoreEvent;

impl BitAriaCore {
    pub fn dsp_config(&self) -> DspConfig {
        self.inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .settings
            .dsp_config
            .sanitized()
    }

    pub fn set_dsp_config(&self, config: DspConfig) -> Result<DspConfig, CoreError> {
        let sanitized = config.sanitized();
        self.inner.session.set_dsp_config(sanitized.clone())?;
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.settings.dsp_config = sanitized.clone();
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path
            && let Err(err) = save_preferences(&path, &settings_clone)
        {
            self.inner.hub.publish(CoreEvent::CoreError {
                message: format!("save preferences failed: {err}"),
            });
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(sanitized)
    }

    pub fn dsp_presets(&self) -> Vec<DspPreset> {
        let mut all = builtin_dsp_presets();
        let custom = self
            .inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .settings
            .dsp_presets
            .clone();
        all.extend(custom);
        all
    }

    pub fn save_dsp_preset(&self, mut preset: DspPreset) -> Result<Vec<DspPreset>, CoreError> {
        let name = preset.name.trim().to_string();
        if name.is_empty() {
            return Err(CoreError::Storage("预设名称不能为空".to_string()));
        }
        preset.name = name;
        preset.builtin = false;
        preset.config = preset.config.sanitized();
        if preset.id.trim().is_empty() {
            preset.id = format!("custom-{}", current_unix_ms());
        }
        if preset.category.trim().is_empty() {
            preset.category = "自定义".to_string();
        }
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(existing) = guard
                .settings
                .dsp_presets
                .iter_mut()
                .find(|p| p.id == preset.id)
            {
                *existing = preset;
            } else {
                guard.settings.dsp_presets.push(preset);
            }
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path {
            let _ = save_preferences(&path, &settings_clone);
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(self.dsp_presets())
    }

    pub fn delete_dsp_preset(&self, id: &str) -> Result<Vec<DspPreset>, CoreError> {
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.settings.dsp_presets.retain(|p| p.id != id);
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path {
            let _ = save_preferences(&path, &settings_clone);
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(self.dsp_presets())
    }

    pub fn parse_autoeq_text(&self, text: &str) -> Result<AutoEqImportResult, CoreError> {
        parse_autoeq_text(text).map_err(CoreError::Storage)
    }
}
