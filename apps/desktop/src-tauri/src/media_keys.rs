#[cfg(windows)]
mod platform {
    use std::sync::mpsc;
    use std::sync::{Arc, Mutex};
    use std::thread::{self, JoinHandle};

    use bitaria_core::{BitAriaCore, MediaKeyAction};
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey, VIRTUAL_KEY, VK_MEDIA_NEXT_TRACK,
        VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK, VK_MEDIA_STOP,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetMessageW, MSG, PM_NOREMOVE, PeekMessageW, PostThreadMessageW, WM_HOTKEY, WM_QUIT,
    };

    const HOTKEY_PLAY_PAUSE: i32 = 1;
    const HOTKEY_NEXT_TRACK: i32 = 2;
    const HOTKEY_PREV_TRACK: i32 = 3;
    const HOTKEY_STOP: i32 = 4;

    struct MediaKeyWorker {
        thread_id: u32,
        handle: JoinHandle<()>,
    }

    struct MediaKeyInner {
        core: BitAriaCore,
        worker: Mutex<Option<MediaKeyWorker>>,
    }

    impl Drop for MediaKeyInner {
        fn drop(&mut self) {
            if let Some(worker) = self.worker.lock().unwrap_or_else(|p| p.into_inner()).take() {
                stop_worker(worker);
            }
        }
    }

    #[derive(Clone)]
    pub struct MediaKeyController {
        inner: Arc<MediaKeyInner>,
    }

    impl MediaKeyController {
        pub fn new(core: BitAriaCore, enabled: bool) -> Self {
            let worker = if enabled {
                start_worker(core.clone())
            } else {
                None
            };
            Self {
                inner: Arc::new(MediaKeyInner {
                    core,
                    worker: Mutex::new(worker),
                }),
            }
        }

        pub fn set_enabled(&self, enabled: bool) {
            let mut guard = self.inner.worker.lock().unwrap_or_else(|p| p.into_inner());
            if enabled {
                if guard.is_none() {
                    *guard = start_worker(self.inner.core.clone());
                }
            } else if let Some(worker) = guard.take() {
                stop_worker(worker);
            }
        }

        pub fn shutdown(&self) {
            if let Some(worker) = self
                .inner
                .worker
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .take()
            {
                stop_worker(worker);
            }
        }
    }

    fn start_worker(core: BitAriaCore) -> Option<MediaKeyWorker> {
        let (ready_tx, ready_rx) = mpsc::channel::<u32>();
        let handle = thread::Builder::new()
            .name("bitaria-media-keys".to_string())
            .spawn(move || {
                run_hotkey_loop(core, ready_tx);
            })
            .ok()?;

        match ready_rx.recv() {
            Ok(thread_id) => Some(MediaKeyWorker { thread_id, handle }),
            Err(_) => {
                let _ = handle.join();
                None
            }
        }
    }

    fn stop_worker(worker: MediaKeyWorker) {
        unsafe {
            let _ = PostThreadMessageW(worker.thread_id, WM_QUIT, WPARAM(0), LPARAM(0));
        }
        if worker.handle.thread().id() != thread::current().id() {
            let _ = worker.handle.join();
        }
    }

    fn run_hotkey_loop(core: BitAriaCore, ready_tx: mpsc::Sender<u32>) {
        let mut msg = MSG::default();
        unsafe {
            let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        }
        let thread_id = unsafe { GetCurrentThreadId() };
        let _ = ready_tx.send(thread_id);

        let bindings: [(i32, VIRTUAL_KEY); 4] = [
            (HOTKEY_PLAY_PAUSE, VK_MEDIA_PLAY_PAUSE),
            (HOTKEY_NEXT_TRACK, VK_MEDIA_NEXT_TRACK),
            (HOTKEY_PREV_TRACK, VK_MEDIA_PREV_TRACK),
            (HOTKEY_STOP, VK_MEDIA_STOP),
        ];

        let mut registered = Vec::with_capacity(bindings.len());
        for (id, vk) in bindings {
            let ok = unsafe { RegisterHotKey(None, id, MOD_NOREPEAT, u32::from(vk.0)) }.is_ok();
            if ok {
                registered.push(id);
            }
        }

        loop {
            let ret = unsafe { GetMessageW(&mut msg, None, 0, 0) };
            if ret.0 <= 0 {
                break;
            }
            if msg.message == WM_HOTKEY {
                let action = match msg.wParam.0 as i32 {
                    HOTKEY_PLAY_PAUSE => Some(MediaKeyAction::PlayPause),
                    HOTKEY_NEXT_TRACK => Some(MediaKeyAction::NextTrack),
                    HOTKEY_PREV_TRACK => Some(MediaKeyAction::PrevTrack),
                    HOTKEY_STOP => Some(MediaKeyAction::Stop),
                    _ => None,
                };
                if let Some(action) = action {
                    let _ = core.handle_media_key(action);
                }
            }
        }

        for id in registered {
            unsafe {
                let _ = UnregisterHotKey(None, id);
            }
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use bitaria_core::BitAriaCore;

    #[derive(Clone)]
    pub struct MediaKeyController;

    impl MediaKeyController {
        pub fn new(_core: BitAriaCore, _enabled: bool) -> Self {
            Self
        }

        pub fn set_enabled(&self, _enabled: bool) {}

        pub fn shutdown(&self) {}
    }
}

pub use platform::MediaKeyController;
