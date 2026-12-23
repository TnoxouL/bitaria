#[cfg(windows)]
mod platform {
    use std::ffi::c_void;
    use std::sync::mpsc::{self, Sender};
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    use bitaria_core::{BitAriaCore, MediaKeyAction, PlayableItem, PlaybackPhase};
    use windows::Foundation::{TimeSpan, TypedEventHandler, Uri};
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsTimelineProperties,
    };
    use windows::Storage::Streams::RandomAccessStreamReference;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize};
    use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;
    use windows::core::{HSTRING, factory};

    enum SmtcCommand {
        UpdateTrack {
            title: String,
            artist: String,
            album: String,
            cover_url: Option<String>,
        },
        UpdatePlayback {
            phase: PlaybackPhase,
            position_ms: u64,
            duration_ms: Option<u64>,
        },
        Shutdown,
    }

    pub struct SmtcController {
        tx: Option<Sender<SmtcCommand>>,
        handle: Option<JoinHandle<()>>,
    }

    impl Drop for SmtcController {
        fn drop(&mut self) {
            self.shutdown();
        }
    }

    impl SmtcController {
        pub fn new(hwnd_raw: isize, core: BitAriaCore) -> Self {
            let (tx, rx) = mpsc::channel::<SmtcCommand>();
            let handle = thread::Builder::new()
                .name("bitaria-win-smtc".to_string())
                .spawn(move || {
                    run_smtc_worker(hwnd_raw, core, rx);
                })
                .ok();
            Self {
                tx: handle.as_ref().map(|_| tx),
                handle,
            }
        }

        pub fn update_track(&self, item: &PlayableItem) {
            let Some(tx) = &self.tx else {
                return;
            };
            let (title, artist, album, cover_url) = match item {
                PlayableItem::ProviderTrack { track } => (
                    track.title.clone(),
                    track.artists.join(" / "),
                    track.album.clone(),
                    track.cover_url.clone(),
                ),
                PlayableItem::LocalFile { path, title } => (
                    title.clone().unwrap_or_else(|| {
                        std::path::Path::new(path)
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("Local Audio")
                            .to_string()
                    }),
                    "Local Library".to_string(),
                    String::new(),
                    None,
                ),
            };
            let _ = tx.send(SmtcCommand::UpdateTrack {
                title,
                artist,
                album,
                cover_url,
            });
        }

        pub fn update_playback(
            &self,
            phase: &PlaybackPhase,
            position_ms: u64,
            duration_ms: Option<u64>,
        ) {
            let Some(tx) = &self.tx else {
                return;
            };
            let _ = tx.send(SmtcCommand::UpdatePlayback {
                phase: phase.clone(),
                position_ms,
                duration_ms,
            });
        }

        pub fn shutdown(&mut self) {
            if let Some(tx) = self.tx.take() {
                let _ = tx.send(SmtcCommand::Shutdown);
            }
            if let Some(handle) = self.handle.take()
                && handle.thread().id() != thread::current().id()
            {
                let _ = handle.join();
            }
        }
    }

    fn run_smtc_worker(hwnd_raw: isize, core: BitAriaCore, rx: mpsc::Receiver<SmtcCommand>) {
        let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
        let smtc = match init_smtc(hwnd_raw, core) {
            Some(ctrl) => ctrl,
            None => {
                if com_ok {
                    unsafe { CoUninitialize() };
                }
                return;
            }
        };

        let mut last_timeline = Instant::now() - Duration::from_secs(5);
        let mut last_status: Option<MediaPlaybackStatus> = None;

        while let Ok(cmd) = rx.recv() {
            match cmd {
                SmtcCommand::UpdateTrack {
                    title,
                    artist,
                    album,
                    cover_url,
                } => {
                    apply_track_metadata(&smtc, &title, &artist, &album, cover_url.as_deref());
                }
                SmtcCommand::UpdatePlayback {
                    phase,
                    position_ms,
                    duration_ms,
                } => {
                    let status = match phase {
                        PlaybackPhase::Playing => MediaPlaybackStatus::Playing,
                        PlaybackPhase::Paused => MediaPlaybackStatus::Paused,
                        PlaybackPhase::Loading => MediaPlaybackStatus::Changing,
                        PlaybackPhase::Stopped
                        | PlaybackPhase::Idle
                        | PlaybackPhase::Failed { .. } => MediaPlaybackStatus::Stopped,
                    };
                    if last_status != Some(status) {
                        let _ = smtc.SetPlaybackStatus(status);
                        last_status = Some(status);
                    }
                    if last_timeline.elapsed() >= Duration::from_millis(900) {
                        apply_timeline(&smtc, position_ms, duration_ms);
                        last_timeline = Instant::now();
                    }
                }
                SmtcCommand::Shutdown => break,
            }
        }

        let _ = smtc.SetPlaybackStatus(MediaPlaybackStatus::Closed);
        let _ = smtc.SetIsEnabled(false);
        if com_ok {
            unsafe { CoUninitialize() };
        }
    }

    fn init_smtc(hwnd_raw: isize, core: BitAriaCore) -> Option<SystemMediaTransportControls> {
        let interop: ISystemMediaTransportControlsInterop =
            factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>().ok()?;
        let hwnd = HWND(hwnd_raw as *mut c_void);
        let smtc: SystemMediaTransportControls = unsafe { interop.GetForWindow(hwnd) }.ok()?;

        let _ = smtc.SetIsEnabled(true);
        let _ = smtc.SetIsPlayEnabled(true);
        let _ = smtc.SetIsPauseEnabled(true);
        let _ = smtc.SetIsStopEnabled(true);
        let _ = smtc.SetIsNextEnabled(true);
        let _ = smtc.SetIsPreviousEnabled(true);

        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_, args| {
            let Some(args) = args.as_ref() else {
                return Ok(());
            };
            let Ok(button) = args.Button() else {
                return Ok(());
            };
            let action = match button {
                SystemMediaTransportControlsButton::Play => {
                    let _ = core.resume();
                    None
                }
                SystemMediaTransportControlsButton::Pause => {
                    let _ = core.pause();
                    None
                }
                SystemMediaTransportControlsButton::Stop => Some(MediaKeyAction::Stop),
                SystemMediaTransportControlsButton::Next => Some(MediaKeyAction::NextTrack),
                SystemMediaTransportControlsButton::Previous => Some(MediaKeyAction::PrevTrack),
                _ => None,
            };
            if let Some(act) = action {
                let _ = core.handle_media_key(act);
            }
            Ok(())
        });
        let _ = smtc.ButtonPressed(&handler);
        Some(smtc)
    }

    fn apply_track_metadata(
        smtc: &SystemMediaTransportControls,
        title: &str,
        artist: &str,
        album: &str,
        cover_url: Option<&str>,
    ) {
        let Ok(updater) = smtc.DisplayUpdater() else {
            return;
        };
        let _ = updater.ClearAll();
        let _ = updater.SetType(MediaPlaybackType::Music);
        if let Ok(music) = updater.MusicProperties() {
            let _ = music.SetTitle(&HSTRING::from(title));
            let _ = music.SetArtist(&HSTRING::from(artist));
            let _ = music.SetAlbumTitle(&HSTRING::from(album));
        }
        if let Some(url) = cover_url
            && !url.trim().is_empty()
            && let Ok(uri) = Uri::CreateUri(&HSTRING::from(url.trim()))
            && let Ok(thumb) = RandomAccessStreamReference::CreateFromUri(&uri)
        {
            let _ = updater.SetThumbnail(&thumb);
        }
        let _ = updater.Update();
    }

    fn apply_timeline(
        smtc: &SystemMediaTransportControls,
        position_ms: u64,
        duration_ms: Option<u64>,
    ) {
        let Ok(props) = SystemMediaTransportControlsTimelineProperties::new() else {
            return;
        };
        let end_ms = duration_ms.unwrap_or(0).max(position_ms);
        let to_100ns = |ms: u64| TimeSpan {
            Duration: i64::try_from(ms.saturating_mul(10_000)).unwrap_or(i64::MAX),
        };
        let _ = props.SetStartTime(to_100ns(0));
        let _ = props.SetMinSeekTime(to_100ns(0));
        let _ = props.SetPosition(to_100ns(position_ms));
        let _ = props.SetEndTime(to_100ns(end_ms));
        let _ = props.SetMaxSeekTime(to_100ns(end_ms));
        let _ = smtc.UpdateTimelineProperties(&props);
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use bitaria_core::{BitAriaCore, PlayableItem, PlaybackPhase};

    use crate::mpris::LinuxMprisController;

    pub struct SmtcController {
        inner: LinuxMprisController,
    }

    impl SmtcController {
        pub fn new(_hwnd_raw: isize, core: BitAriaCore) -> Self {
            Self {
                inner: LinuxMprisController::new(core),
            }
        }

        pub fn update_track(&self, item: &PlayableItem) {
            self.inner.update_track(item);
        }

        pub fn update_playback(
            &self,
            phase: &PlaybackPhase,
            position_ms: u64,
            duration_ms: Option<u64>,
        ) {
            self.inner.update_playback(phase, position_ms, duration_ms);
        }

        pub fn shutdown(&mut self) {
            self.inner.shutdown();
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use bitaria_core::{BitAriaCore, PlayableItem, PlaybackPhase};

    use crate::now_playing::MacOsNowPlayingController;

    pub struct SmtcController {
        inner: MacOsNowPlayingController,
    }

    impl SmtcController {
        pub fn new(_hwnd_raw: isize, core: BitAriaCore) -> Self {
            Self {
                inner: MacOsNowPlayingController::new(core),
            }
        }

        pub fn update_track(&self, item: &PlayableItem) {
            self.inner.update_track(item);
        }

        pub fn update_playback(
            &self,
            phase: &PlaybackPhase,
            position_ms: u64,
            duration_ms: Option<u64>,
        ) {
            self.inner.update_playback(phase, position_ms, duration_ms);
        }

        pub fn shutdown(&mut self) {
            self.inner.shutdown();
        }
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
mod platform {
    use bitaria_core::{BitAriaCore, PlayableItem, PlaybackPhase};

    pub struct SmtcController;

    impl SmtcController {
        pub fn new(_hwnd_raw: isize, _core: BitAriaCore) -> Self {
            Self
        }

        pub fn update_track(&self, _item: &PlayableItem) {}

        pub fn update_playback(
            &self,
            _phase: &PlaybackPhase,
            _position_ms: u64,
            _duration_ms: Option<u64>,
        ) {
        }

        pub fn shutdown(&mut self) {}
    }
}

pub use platform::SmtcController;
