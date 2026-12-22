use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use bitaria_protocol::{
    JsonRpcRequest, JsonRpcResponse, decode_response_line, encode_request_line,
};
use serde_json::Value;

use crate::error::ProviderHostError;

const MAX_STDERR_LINES: usize = 32;
const MAX_STDERR_LINE_CHARS: usize = 512;
const GRACEFUL_EXIT_POLLS: usize = 30;
const GRACEFUL_EXIT_POLL_INTERVAL_MS: u64 = 10;

type ResponseWaiter = mpsc::SyncSender<Result<JsonRpcResponse, ProviderHostError>>;
type PendingMap = HashMap<u64, ResponseWaiter>;

#[derive(Debug, Clone)]
pub struct ProviderLaunchConfig {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub envs: Vec<(String, String)>,
    pub current_dir: Option<PathBuf>,
}

impl ProviderLaunchConfig {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        Self {
            program: program.into(),
            args: Vec::new(),
            envs: Vec::new(),
            current_dir: None,
        }
    }

    pub fn arg(mut self, arg: impl Into<String>) -> Self {
        self.args.push(arg.into());
        self
    }

    pub fn args<I, S>(mut self, args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.args.extend(args.into_iter().map(Into::into));
        self
    }

    pub fn env(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.envs.push((key.into(), value.into()));
        self
    }

    pub fn current_dir(mut self, dir: impl Into<PathBuf>) -> Self {
        self.current_dir = Some(dir.into());
        self
    }
}

pub struct StdioProviderProcess {
    pid: u32,
    stdin: Mutex<Option<ChildStdin>>,
    child: Mutex<Child>,
    next_id: AtomicU64,
    alive: Arc<AtomicBool>,
    shutting_down: AtomicBool,
    pending: Arc<Mutex<PendingMap>>,
    stderr_ring: Arc<Mutex<VecDeque<String>>>,
    stdout_worker: Mutex<Option<JoinHandle<()>>>,
    stderr_worker: Mutex<Option<JoinHandle<()>>>,
}

impl StdioProviderProcess {
    pub fn spawn(config: &ProviderLaunchConfig) -> Result<Self, ProviderHostError> {
        let mut cmd = Command::new(&config.program);
        cmd.args(&config.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        for (key, value) in &config.envs {
            cmd.env(key, value);
        }
        if let Some(dir) = &config.current_dir {
            cmd.current_dir(dir);
        }

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|source| ProviderHostError::SpawnFailed {
                program: config.program.clone(),
                source,
            })?;
        let pid = child.id();

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| ProviderHostError::SpawnFailed {
                program: config.program.clone(),
                source: std::io::Error::other("missing child stdin pipe"),
            })?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| ProviderHostError::SpawnFailed {
                program: config.program.clone(),
                source: std::io::Error::other("missing child stdout pipe"),
            })?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| ProviderHostError::SpawnFailed {
                program: config.program.clone(),
                source: std::io::Error::other("missing child stderr pipe"),
            })?;

        let alive = Arc::new(AtomicBool::new(true));
        let pending = Arc::new(Mutex::new(HashMap::new()));
        let stderr_ring = Arc::new(Mutex::new(VecDeque::with_capacity(MAX_STDERR_LINES)));

        let stderr_worker = spawn_stderr_drain(stderr, Arc::clone(&stderr_ring));
        let stdout_worker = spawn_stdout_router(
            stdout,
            Arc::clone(&alive),
            Arc::clone(&pending),
            Arc::clone(&stderr_ring),
        );

        Ok(Self {
            pid,
            stdin: Mutex::new(Some(stdin)),
            child: Mutex::new(child),
            next_id: AtomicU64::new(1),
            alive,
            shutting_down: AtomicBool::new(false),
            pending,
            stderr_ring,
            stdout_worker: Mutex::new(Some(stdout_worker)),
            stderr_worker: Mutex::new(Some(stderr_worker)),
        })
    }

    pub fn pid(&self) -> u32 {
        self.pid
    }

    pub fn is_alive(&self) -> bool {
        if !self.alive.load(Ordering::Acquire) {
            return false;
        }
        let mut child = self
            .child
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match child.try_wait() {
            Ok(None) => self.alive.load(Ordering::Acquire),
            Ok(Some(_)) | Err(_) => {
                self.alive.store(false, Ordering::Release);
                false
            }
        }
    }

    pub fn recent_stderr(&self) -> String {
        collect_stderr_snapshot(&self.stderr_ring)
    }

    pub fn call_raw(
        &self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<JsonRpcResponse, ProviderHostError> {
        if !self.is_alive() {
            return Err(self.exited_error("provider process is not running"));
        }

        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = JsonRpcRequest::new(id, method, params);
        let encoded_line = encode_request_line(&request)?;
        let (tx, rx) = mpsc::sync_channel(1);

        {
            let mut pending_guard = self
                .pending
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if !self.alive.load(Ordering::Acquire) {
                return Err(self.exited_error("provider stdout closed before dispatch"));
            }
            pending_guard.insert(id, tx);
        }

        let write_outcome = {
            let mut stdin_guard = self
                .stdin
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            match stdin_guard.as_mut() {
                Some(pipe) => pipe
                    .write_all(encoded_line.as_bytes())
                    .and_then(|()| pipe.flush()),
                None => Err(std::io::Error::new(
                    std::io::ErrorKind::BrokenPipe,
                    "child stdin already closed",
                )),
            }
        };

        if let Err(io_err) = write_outcome {
            self.remove_pending(id);
            self.alive.store(false, Ordering::Release);
            return Err(self.exited_error(&format!("stdin write failed: {io_err}")));
        }

        match rx.recv_timeout(timeout) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                self.remove_pending(id);
                let timeout_ms = u64::try_from(timeout.as_millis()).unwrap_or(u64::MAX);
                Err(ProviderHostError::RequestTimeout {
                    method: method.to_string(),
                    id,
                    timeout_ms,
                })
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                Err(self.exited_error("response channel disconnected"))
            }
        }
    }

    pub fn shutdown(&self) {
        if self.shutting_down.swap(true, Ordering::AcqRel) {
            return;
        }
        self.alive.store(false, Ordering::Release);

        let closed_gracefully = if let Ok(mut stdin_guard) = self.stdin.try_lock() {
            drop(stdin_guard.take());
            true
        } else {
            false
        };

        {
            let mut child = self
                .child
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let mut exited = false;
            let polls = if closed_gracefully {
                GRACEFUL_EXIT_POLLS
            } else {
                0
            };
            for _ in 0..polls {
                match child.try_wait() {
                    Ok(Some(_)) | Err(_) => {
                        exited = true;
                        break;
                    }
                    Ok(None) => {
                        thread::sleep(Duration::from_millis(GRACEFUL_EXIT_POLL_INTERVAL_MS));
                    }
                }
            }
            if !exited {
                let _ = child.kill();
                let _ = child.wait();
            }
        }

        let _ = self
            .stdin
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take();

        join_worker(&self.stdout_worker);
        join_worker(&self.stderr_worker);
    }

    fn remove_pending(&self, id: u64) {
        let mut guard = self
            .pending
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.remove(&id);
    }

    fn exited_error(&self, detail: &str) -> ProviderHostError {
        ProviderHostError::ProcessExited {
            detail: detail.to_string(),
            recent_stderr: self.recent_stderr(),
        }
    }
}

impl Drop for StdioProviderProcess {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn join_worker(slot: &Mutex<Option<JoinHandle<()>>>) {
    let handle_opt = slot
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take();
    if let Some(handle) = handle_opt
        && handle.thread().id() != thread::current().id()
    {
        let _ = handle.join();
    }
}

fn push_stderr_line(stderr_ring: &Mutex<VecDeque<String>>, text: String) {
    if text.is_empty() {
        return;
    }
    let truncated: String = text.chars().take(MAX_STDERR_LINE_CHARS).collect();
    let mut guard = stderr_ring
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.len() >= MAX_STDERR_LINES {
        guard.pop_front();
    }
    guard.push_back(truncated);
}

fn collect_stderr_snapshot(stderr_ring: &Mutex<VecDeque<String>>) -> String {
    let guard = stderr_ring
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    guard.iter().cloned().collect::<Vec<_>>().join(" | ")
}

fn spawn_stderr_drain(
    stderr: ChildStderr,
    stderr_ring: Arc<Mutex<VecDeque<String>>>,
) -> JoinHandle<()> {
    thread::spawn(move || {
        let mut reader = BufReader::new(stderr);
        let mut raw_line = Vec::with_capacity(256);
        loop {
            raw_line.clear();
            match reader.read_until(b'\n', &mut raw_line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let rendered = String::from_utf8_lossy(&raw_line).trim().to_string();
                    push_stderr_line(&stderr_ring, rendered);
                }
            }
        }
    })
}

fn spawn_stdout_router(
    stdout: ChildStdout,
    alive: Arc<AtomicBool>,
    pending: Arc<Mutex<PendingMap>>,
    stderr_ring: Arc<Mutex<VecDeque<String>>>,
) -> JoinHandle<()> {
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::with_capacity(512);
        let mut exit_reason = "provider stdout reached EOF".to_string();

        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    match decode_response_line(trimmed) {
                        Ok(response) => {
                            let waiter = pending
                                .lock()
                                .unwrap_or_else(|poisoned| poisoned.into_inner())
                                .remove(&response.id);
                            if let Some(tx) = waiter {
                                let _ = tx.send(Ok(response));
                            }
                        }
                        Err(frame_err) => {
                            push_stderr_line(
                                &stderr_ring,
                                format!("discarded malformed stdout frame: {frame_err}"),
                            );
                        }
                    }
                }
                Err(io_err) => {
                    exit_reason = format!("provider stdout read error: {io_err}");
                    break;
                }
            }
        }

        let waiters: Vec<ResponseWaiter> = {
            let mut guard = pending
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            alive.store(false, Ordering::Release);
            guard.drain().map(|(_, tx)| tx).collect()
        };

        if !waiters.is_empty() {
            let recent = collect_stderr_snapshot(&stderr_ring);
            for tx in waiters {
                let _ = tx.send(Err(ProviderHostError::ProcessExited {
                    detail: exit_reason.clone(),
                    recent_stderr: recent.clone(),
                }));
            }
        }
    })
}
