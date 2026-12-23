use std::sync::Mutex;
use std::time::Duration;

use bitaria_core::{BitAriaCore, MediaKeyAction, PlayableItem, PlaybackPhase};
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};

pub struct MacOsNowPlayingController {
    controls: Mutex<Option<MediaControls>>,
}

impl MacOsNowPlayingController {
    pub fn new(core: BitAriaCore) -> Self {
        let config = PlatformConfig {
            dbus_name: "bitaria",
            display_name: "BitAria",
            hwnd: None,
        };
        let mut controls = MediaControls::new(config).ok();
        if let Some(ref mut ctrl) = controls {
            let _ = ctrl.attach(move |event| match event {
                MediaControlEvent::Play => {
                    let _ = core.resume();
                }
                MediaControlEvent::Pause => {
                    let _ = core.pause();
                }
                MediaControlEvent::Toggle => {
                    let _ = core.handle_media_key(MediaKeyAction::PlayPause);
                }
                MediaControlEvent::Stop => {
                    let _ = core.handle_media_key(MediaKeyAction::Stop);
                }
                MediaControlEvent::Next => {
                    let _ = core.handle_media_key(MediaKeyAction::NextTrack);
                }
                MediaControlEvent::Previous => {
                    let _ = core.handle_media_key(MediaKeyAction::PrevTrack);
                }
                MediaControlEvent::SetPosition(MediaPosition(pos)) => {
                    let ms = u64::try_from(pos.as_millis()).unwrap_or(0);
                    let _ = core.seek(ms);
                }
                _ => {}
            });
        }
        Self {
            controls: Mutex::new(controls),
        }
    }

    pub fn update_track(&self, item: &PlayableItem) {
        let mut guard = self.controls.lock().unwrap_or_else(|p| p.into_inner());
        let Some(ctrl) = guard.as_mut() else {
            return;
        };
        match item {
            PlayableItem::ProviderTrack { track } => {
                let artist = track.artists.join(" / ");
                let duration = track.duration_ms.map(Duration::from_millis);
                let _ = ctrl.set_metadata(MediaMetadata {
                    title: Some(&track.title),
                    artist: Some(&artist),
                    album: Some(&track.album),
                    cover_url: track.cover_url.as_deref(),
                    duration,
                });
            }
            PlayableItem::LocalFile { path, title } => {
                let fallback_title = std::path::Path::new(path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Local Audio");
                let resolved = title.as_deref().unwrap_or(fallback_title);
                let _ = ctrl.set_metadata(MediaMetadata {
                    title: Some(resolved),
                    artist: Some("Local Library"),
                    album: None,
                    cover_url: None,
                    duration: None,
                });
            }
        }
    }

    pub fn update_playback(
        &self,
        phase: &PlaybackPhase,
        position_ms: u64,
        _duration_ms: Option<u64>,
    ) {
        let mut guard = self.controls.lock().unwrap_or_else(|p| p.into_inner());
        let Some(ctrl) = guard.as_mut() else {
            return;
        };
        let progress = Some(MediaPosition(Duration::from_millis(position_ms)));
        let playback = match phase {
            PlaybackPhase::Playing => MediaPlayback::Playing { progress },
            PlaybackPhase::Paused => MediaPlayback::Paused { progress },
            PlaybackPhase::Loading
            | PlaybackPhase::Stopped
            | PlaybackPhase::Idle
            | PlaybackPhase::Failed { .. } => MediaPlayback::Stopped,
        };
        let _ = ctrl.set_playback(playback);
    }

    pub fn shutdown(&mut self) {
        let mut guard = self.controls.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(mut ctrl) = guard.take() {
            let _ = ctrl.detach();
        }
    }
}
