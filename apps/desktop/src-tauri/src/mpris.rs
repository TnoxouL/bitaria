use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;

use bitaria_core::{BitAriaCore, MediaKeyAction, PlayableItem, PlaybackPhase};
use tauri::{AppHandle, Manager};
use zbus::fdo;
use zbus::zvariant::{ObjectPath, OwnedObjectPath, OwnedValue, Value};

static MPRIS_APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

pub fn register_app_handle(app: AppHandle) {
    let _ = MPRIS_APP_HANDLE.set(app);
}

#[derive(Debug, Clone)]
struct MprisState {
    playback_status: String,
    track_id: String,
    title: String,
    artists: Vec<String>,
    album: String,
    art_url: Option<String>,
    length_us: i64,
    position_us: i64,
}

impl Default for MprisState {
    fn default() -> Self {
        Self {
            playback_status: "Stopped".to_string(),
            track_id: "/org/mpris/MediaPlayer2/BitAria/Track/0".to_string(),
            title: String::new(),
            artists: Vec::new(),
            album: String::new(),
            art_url: None,
            length_us: 0,
            position_us: 0,
        }
    }
}

struct MprisRoot;

#[zbus::interface(name = "org.mpris.MediaPlayer2")]
impl MprisRoot {
    fn raise(&self) {
        if let Some(app) = MPRIS_APP_HANDLE.get()
            && let Some(win) = app.get_webview_window("main")
        {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
    }

    fn quit(&self) {}

    #[zbus(property)]
    fn can_quit(&self) -> bool {
        false
    }

    #[zbus(property)]
    fn can_raise(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn has_track_list(&self) -> bool {
        false
    }

    #[zbus(property)]
    fn identity(&self) -> &'static str {
        "BitAria"
    }

    #[zbus(property)]
    fn desktop_entry(&self) -> &'static str {
        "bitaria"
    }

    #[zbus(property)]
    fn supported_uri_schemes(&self) -> Vec<String> {
        Vec::new()
    }

    #[zbus(property)]
    fn supported_mime_types(&self) -> Vec<String> {
        Vec::new()
    }
}

struct MprisPlayer {
    core: BitAriaCore,
    state: Arc<Mutex<MprisState>>,
}

#[zbus::interface(name = "org.mpris.MediaPlayer2.Player")]
impl MprisPlayer {
    fn next(&self) {
        let _ = self.core.handle_media_key(MediaKeyAction::NextTrack);
    }

    fn previous(&self) {
        let _ = self.core.handle_media_key(MediaKeyAction::PrevTrack);
    }

    fn pause(&self) {
        let _ = self.core.pause();
    }

    fn play_pause(&self) {
        let _ = self.core.handle_media_key(MediaKeyAction::PlayPause);
    }

    fn stop(&self) {
        let _ = self.core.handle_media_key(MediaKeyAction::Stop);
    }

    fn play(&self) {
        let _ = self.core.resume();
    }

    fn seek(&self, offset_us: i64) {
        let cur = self
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .position_us;
        let next_us = cur.saturating_add(offset_us).max(0);
        let _ = self.core.seek(u64::try_from(next_us / 1_000).unwrap_or(0));
    }

    fn set_position(&self, _track_id: ObjectPath<'_>, position_us: i64) {
        let pos_ms = u64::try_from(position_us.max(0) / 1_000).unwrap_or(0);
        let _ = self.core.seek(pos_ms);
    }

    #[zbus(property)]
    fn playback_status(&self) -> String {
        self.state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .playback_status
            .clone()
    }

    #[zbus(property)]
    fn rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn minimum_rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn maximum_rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn volume(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn position(&self) -> i64 {
        self.state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .position_us
    }

    #[zbus(property)]
    fn metadata(&self) -> fdo::Result<HashMap<String, OwnedValue>> {
        let st = self.state.lock().unwrap_or_else(|p| p.into_inner()).clone();
        let mut map = HashMap::new();
        if let Ok(path) = OwnedObjectPath::try_from(st.track_id)
            && let Ok(val) = OwnedValue::try_from(Value::from(path))
        {
            map.insert("mpris:trackid".to_string(), val);
        }
        if st.length_us > 0
            && let Ok(val) = OwnedValue::try_from(Value::from(st.length_us))
        {
            map.insert("mpris:length".to_string(), val);
        }
        if !st.title.is_empty()
            && let Ok(val) = OwnedValue::try_from(Value::from(st.title))
        {
            map.insert("xesam:title".to_string(), val);
        }
        if !st.artists.is_empty()
            && let Ok(val) = OwnedValue::try_from(Value::from(st.artists))
        {
            map.insert("xesam:artist".to_string(), val);
        }
        if !st.album.is_empty()
            && let Ok(val) = OwnedValue::try_from(Value::from(st.album))
        {
            map.insert("xesam:album".to_string(), val);
        }
        if let Some(url) = st.art_url
            && !url.trim().is_empty()
            && let Ok(val) = OwnedValue::try_from(Value::from(url))
        {
            map.insert("mpris:artUrl".to_string(), val);
        }
        Ok(map)
    }

    #[zbus(property)]
    fn can_go_next(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_go_previous(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_play(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_pause(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_seek(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_control(&self) -> bool {
        true
    }
}

enum MprisCommand {
    TrackChanged,
    PlaybackChanged,
    Shutdown,
}

pub struct LinuxMprisController {
    state: Arc<Mutex<MprisState>>,
    tx: Option<tokio::sync::mpsc::UnboundedSender<MprisCommand>>,
}

impl LinuxMprisController {
    pub fn new(core: BitAriaCore) -> Self {
        let state = Arc::new(Mutex::new(MprisState::default()));
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<MprisCommand>();
        let worker_state = Arc::clone(&state);

        tauri::async_runtime::spawn(async move {
            let player = MprisPlayer {
                core,
                state: worker_state,
            };
            let Ok(builder) = zbus::connection::Builder::session() else {
                return;
            };
            let Ok(builder) = builder.name("org.mpris.MediaPlayer2.bitaria") else {
                return;
            };
            let Ok(builder) = builder.serve_at("/org/mpris/MediaPlayer2", MprisRoot) else {
                return;
            };
            let Ok(builder) = builder.serve_at("/org/mpris/MediaPlayer2", player) else {
                return;
            };
            let Ok(conn) = builder.build().await else {
                return;
            };

            while let Some(cmd) = rx.recv().await {
                let Ok(iface_ref) = conn
                    .object_server()
                    .interface::<_, MprisPlayer>("/org/mpris/MediaPlayer2")
                    .await
                else {
                    break;
                };
                let emitter = iface_ref.signal_emitter();
                match cmd {
                    MprisCommand::TrackChanged => {
                        let _ = iface_ref.get().await.metadata_changed(emitter).await;
                    }
                    MprisCommand::PlaybackChanged => {
                        let _ = iface_ref.get().await.playback_status_changed(emitter).await;
                    }
                    MprisCommand::Shutdown => break,
                }
            }
        });

        Self {
            state,
            tx: Some(tx),
        }
    }

    pub fn update_track(&self, item: &PlayableItem) {
        let mut st = self.state.lock().unwrap_or_else(|p| p.into_inner());
        match item {
            PlayableItem::ProviderTrack { track } => {
                let safe_id: String = track
                    .id
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                    .collect();
                let suffix = if safe_id.is_empty() { "0" } else { &safe_id };
                st.track_id = format!("/org/mpris/MediaPlayer2/BitAria/Track/{suffix}");
                st.title = track.title.clone();
                st.artists = track.artists.clone();
                st.album = track.album.clone();
                st.art_url = track.cover_url.clone();
                st.length_us = i64::try_from(track.duration_ms.unwrap_or(0).saturating_mul(1_000))
                    .unwrap_or(0);
                if let Some(remote_url) = track.cover_url.clone()
                    && (remote_url.starts_with("http://") || remote_url.starts_with("https://"))
                {
                    let state_arc = Arc::clone(&self.state);
                    let tx_opt = self.tx.clone();
                    let expected_tid = st.track_id.clone();
                    let file_name = format!("bitaria-mpris-art-{suffix}.jpg");
                    let _ = thread::Builder::new()
                        .name("bitaria-mpris-art".to_string())
                        .spawn(move || {
                            let url = if remote_url.starts_with("http://") {
                                format!("https://{}", &remote_url["http://".len()..])
                            } else {
                                remote_url
                            };
                            let Ok(resp) = ureq::get(&url)
                                .set("Referer", "https://music.163.com/")
                                .call()
                            else {
                                return;
                            };
                            let mut bytes = Vec::new();
                            if resp.into_reader().read_to_end(&mut bytes).is_err() || bytes.is_empty() {
                                return;
                            }
                            let art_path = std::env::temp_dir().join(file_name);
                            if fs::write(&art_path, &bytes).is_ok() {
                                let mut guard = state_arc.lock().unwrap_or_else(|p| p.into_inner());
                                if guard.track_id == expected_tid {
                                    guard.art_url = Some(format!("file://{}", art_path.display()));
                                    drop(guard);
                                    if let Some(tx) = tx_opt {
                                        let _ = tx.send(MprisCommand::TrackChanged);
                                    }
                                }
                            }
                        });
                }
            }
            PlayableItem::LocalFile { path, title } => {
                st.track_id = "/org/mpris/MediaPlayer2/BitAria/Track/local".to_string();
                st.title = title.clone().unwrap_or_else(|| {
                    std::path::Path::new(path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("Local Audio")
                        .to_string()
                });
                st.artists = vec!["Local Library".to_string()];
                st.album = String::new();
                st.art_url = None;
                st.length_us = 0;
            }
        }
        drop(st);
        if let Some(ref tx) = self.tx {
            let _ = tx.send(MprisCommand::TrackChanged);
        }
    }

    pub fn update_playback(
        &self,
        phase: &PlaybackPhase,
        position_ms: u64,
        duration_ms: Option<u64>,
    ) {
        let next_status = match phase {
            PlaybackPhase::Playing => "Playing",
            PlaybackPhase::Paused => "Paused",
            PlaybackPhase::Loading
            | PlaybackPhase::Stopped
            | PlaybackPhase::Idle
            | PlaybackPhase::Failed { .. } => "Stopped",
        };
        let mut st = self.state.lock().unwrap_or_else(|p| p.into_inner());
        let status_changed = st.playback_status != next_status;
        st.playback_status = next_status.to_string();
        st.position_us = i64::try_from(position_ms.saturating_mul(1_000)).unwrap_or(0);
        if let Some(dur) = duration_ms {
            st.length_us = i64::try_from(dur.saturating_mul(1_000)).unwrap_or(0);
        }
        drop(st);
        if status_changed && let Some(ref tx) = self.tx {
            let _ = tx.send(MprisCommand::PlaybackChanged);
        }
    }

    pub fn shutdown(&mut self) {
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(MprisCommand::Shutdown);
        }
    }
}
