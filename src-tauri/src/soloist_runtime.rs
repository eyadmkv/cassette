use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use std::sync::{Arc, Mutex};
use std::thread;

/// How long Soloist gets to accept a key before Cassette stops waiting.
const KEY_PROVISION_TIMEOUT: Duration = Duration::from_secs(15);
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

const DEVICE_NAME: &str = "Cassette";
const STARTUP_TIMEOUT: Duration = Duration::from_secs(20);
const RESTART_LIMIT: usize = 3;

/// Where we record the engine we started, so a later run can end it instead of
/// finding its data directory locked by a process nobody tracks.
const ENGINE_PID_FILE: &str = "engine.pid";

/// What the engine printed on its last start. Its own words are the only way to
/// tell a key Spotify refused from a machine with no route to Spotify.
const ENGINE_LOG_FILE: &str = "engine-last.log";

fn engine_pid_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("soloist").join(ENGINE_PID_FILE)
}

fn remember_engine(app_data_dir: &Path, pid: u32) {
    let path = engine_pid_path(app_data_dir);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, pid.to_string());
}

/// End an engine a previous run left behind.
///
/// Dropping a child handle does not end the process on Windows, and the engine
/// outlives a parent that is killed, so a stale one can hold the data directory
/// and make every later start fail with a lock error.
/// End the engine an earlier build left running, if the record still names it.
///
/// Soloist is dormant, so nothing starts it any more, but a machine that ran an
/// earlier build can still have a soloist.exe holding the data folder and the
/// device name. This only reads the record, removes it, and ends that process
/// when it proves to be our own engine: it never starts anything.
pub fn end_previous_engine(app_data_dir: &Path) {
    let path = engine_pid_path(app_data_dir);
    let Ok(text) = std::fs::read_to_string(&path) else {
        return;
    };
    let _ = std::fs::remove_file(&path);
    let Ok(pid) = text.trim().parse::<u32>() else {
        return;
    };
    // Windows reuses process ids. A pid file left by an earlier run can name a
    // process that has nothing to do with us, and killing that would be far
    // worse than a locked data folder, so the process has to prove it is ours.
    let engine = app_data_dir.join("soloist").join("soloist.exe");
    if !process_is_our_engine(pid, &engine) {
        eprintln!(
            "Cassette found a stale engine record for pid {pid}, but that process is not our Soloist, so it was left alone."
        );
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-9", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    thread::sleep(Duration::from_millis(300));
}

/// Provision a key for the Windows proof job, which cannot click Settings.
pub fn provision_key_for_probe(
    app_data_dir: &Path,
    executable: &Path,
    key: &str,
) -> Result<(), String> {
    let data_dir = app_data_dir.join("soloist").join("data");
    provision_with_retry(app_data_dir, executable, &data_dir, key)
}

/// Whether a process id still belongs to the engine in our own folder.
fn process_is_our_engine(pid: u32, engine: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let script = format!(
            "$p = Get-Process -Id {pid} -ErrorAction SilentlyContinue; if ($p) {{ $p.Path }}"
        );
        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let Ok(output) = output else {
            return false;
        };
        let seen = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if seen.is_empty() {
            return false;
        }
        let seen_path = PathBuf::from(&seen);
        let ours = engine;
        seen_path
            .file_name()
            .zip(ours.file_name())
            .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
            && seen_path.parent().zip(ours.parent()).is_some_and(|(a, b)| {
                a.to_string_lossy()
                    .eq_ignore_ascii_case(&b.to_string_lossy())
            })
    }
    #[cfg(not(windows))]
    {
        match std::fs::read_link(format!("/proc/{pid}/exe")) {
            Ok(target) => target == engine,
            Err(_) => false,
        }
    }
}

/// Provision the key, and if the data directory is locked, end the engine we
/// left behind and try once more rather than reporting a dead end.
/// Where we record that the engine was given a key, so a proof can tell a
/// provisioning run from a start that used the key already there.
fn key_marker_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("soloist").join("key-provisioned.txt")
}

fn record_key_provisioned(app_data_dir: &Path) {
    let path = key_marker_path(app_data_dir);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(path, "provisioned");
}

fn provision_with_retry(
    app_data_dir: &Path,
    executable: &Path,
    data_dir: &Path,
    key: &str,
) -> Result<(), String> {
    match provision_api_key(executable, data_dir, key) {
        Ok(()) => {
            record_key_provisioned(app_data_dir);
            Ok(())
        }
        Err(error) if error.to_ascii_lowercase().contains("lock") => {
            eprintln!("Soloist's data folder was locked; ending the engine we left behind and trying once more.");
            end_previous_engine(app_data_dir);
            provision_api_key(executable, data_dir, key)
        }
        Err(error) => Err(error),
    }
}

/// What Soloist says when it never came up. It is the one error that means the
/// engine needs something more than another try.
const STARTUP_EXIT_PREFIX: &str = "Soloist exited before its WebSocket API became available";
const MAX_FRAME_SIZE: usize = 2 * 1024 * 1024;

/// Where Spotify publishes the current Soloist builds. Cassette links here
/// rather than bundling or redistributing the executable.
const SOLOIST_DOWNLOAD_URL: &str =
    "https://developer.spotify.com/personal/documentation/soloist/reference/downloads-and-updates";

#[derive(Default)]
pub struct Supervisor {
    inner: Arc<Inner>,
}

#[derive(Default)]
struct Inner {
    snapshot: Mutex<Value>,
    writer: Mutex<Option<(u64, Arc<WsWriter>)>>,
    child: Mutex<Option<(u64, Child)>>,
    exit_status: Mutex<Option<(u64, Option<i32>)>>,
    lifecycle: Mutex<()>,
    generation: AtomicU64,
    stopping: AtomicBool,
    /// Set when the saved key changed, so the next start writes it to the engine
    /// instead of starting with whatever key the engine already holds.
    key_changed: AtomicBool,
}

struct WsWriter {
    stream: Mutex<TcpStream>,
}

impl Supervisor {
    pub fn start(&self, app: AppHandle) {
        let _lifecycle = self
            .inner
            .lifecycle
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let generation = self.inner.generation.fetch_add(1, Ordering::SeqCst) + 1;
        self.inner.stopping.store(false, Ordering::SeqCst);
        if let Ok(mut exit_status) = self.inner.exit_status.lock() {
            *exit_status = None;
        }
        self.clear_writer();
        self.kill_child();

        let inner = Arc::clone(&self.inner);
        publish(&app, &inner, snapshot("connecting", None));

        thread::spawn(move || {
            if let Err(error) = supervise(app.clone(), Arc::clone(&inner), generation) {
                if is_current(&inner, generation) {
                    publish(&app, &inner, snapshot("error", Some(&error)));
                }
            }
            if is_current(&inner, generation) {
                inner.stopping.store(true, Ordering::SeqCst);
                clear_writer_for(&inner, generation);
                kill_child_for(&inner, generation);
            }
        });
    }

    pub fn shutdown(&self) {
        let _lifecycle = self
            .inner
            .lifecycle
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        self.inner.generation.fetch_add(1, Ordering::SeqCst);
        self.inner.stopping.store(true, Ordering::SeqCst);
        self.clear_writer();
        self.kill_child();
    }

    pub fn set_error_state(&self, app: &AppHandle, message: &str) {
        publish(app, &self.inner, snapshot("error", Some(message)));
    }

    pub fn set_stopped_state(&self, app: &AppHandle) {
        publish(app, &self.inner, snapshot("signed-out", None));
    }

    pub fn get_snapshot(&self) -> Result<Value, String> {
        self.inner
            .snapshot
            .lock()
            .map(|value| value.clone())
            .map_err(|_| "Cassette could not read Soloist connection state.".to_string())
    }

    pub fn send(&self, app: &AppHandle, operation: Value) -> Result<(), String> {
        let object = operation
            .as_object()
            .ok_or_else(|| "A Soloist operation must be a JSON object.".to_string())?;
        if object.get("type").and_then(Value::as_str) != Some("command") {
            return Err("A Soloist operation must have type 'command'.".to_string());
        }

        let command = object
            .get("command")
            .and_then(Value::as_str)
            .ok_or_else(|| "A Soloist operation must include a command name.".to_string())?;
        const ALLOWED: &[&str] = &[
            "get_auth_state",
            "get_state",
            "get_queue",
            "play",
            "pause",
            "skip_next",
            "skip_prev",
            "seek",
            "set_volume",
            "set_shuffle",
            "set_repeat_context",
            "set_repeat_track",
            "add_to_queue",
            "activate",
            "deactivate",
        ];
        if !ALLOWED.contains(&command) {
            return Err(format!(
                "Cassette does not allow the Soloist command '{command}'."
            ));
        }

        let writer = self
            .inner
            .writer
            .lock()
            .map_err(|_| "Cassette could not access the Soloist connection.".to_string())?
            .as_ref()
            .map(|(_, writer)| Arc::clone(writer))
            .ok_or_else(|| "Soloist is not connected.".to_string())?;

        let expects_result = !matches!(command, "get_auth_state" | "get_state" | "get_queue");
        if expects_result {
            let mut value = self
                .inner
                .snapshot
                .lock()
                .map_err(|_| "Cassette could not update Soloist command state.".to_string())?;
            value["pending"] = json!(true);
            let current = value.clone();
            drop(value);
            let _ = app.emit("soloist://state", current);
        }

        if let Err(error) = writer.send_text(&operation.to_string()) {
            if expects_result {
                let mut value =
                    self.inner.snapshot.lock().map_err(|_| {
                        "Cassette could not reset Soloist command state.".to_string()
                    })?;
                value["pending"] = json!(false);
                let current = value.clone();
                drop(value);
                let _ = app.emit("soloist://state", current);
            }
            return Err(error);
        }
        Ok(())
    }

    fn clear_writer(&self) {
        clear_writer(&self.inner);
    }

    fn kill_child(&self) {
        kill_child(&self.inner);
    }
}

fn is_current(inner: &Inner, generation: u64) -> bool {
    !inner.stopping.load(Ordering::SeqCst) && inner.generation.load(Ordering::SeqCst) == generation
}

fn snapshot(connection: &str, message: Option<&str>) -> Value {
    let mut value = json!({
        "connection": connection,
        "endpointValidated": false,
        "downloading": false,
        "activeDevice": null,
        "pending": false,
        "playing": false,
        "track": null,
        "positionMs": 0,
        "positionTimestampMs": null,
        "positionSpeed": 1.0,
        "durationMs": 0,
        "volume": 0.8,
        "shuffle": false,
        "repeat": "off"
    });
    if let Some(message) = message {
        value["message"] = json!(message);
    }
    value
}

fn publish(app: &AppHandle, inner: &Inner, value: Value) {
    if let Ok(mut current) = inner.snapshot.lock() {
        *current = value.clone();
    }
    let _ = app.emit("soloist://state", value);
}

fn clear_writer(inner: &Inner) {
    if let Ok(mut writer) = inner.writer.lock() {
        *writer = None;
    }
}

fn clear_writer_for(inner: &Inner, generation: u64) {
    if let Ok(mut writer) = inner.writer.lock() {
        if writer
            .as_ref()
            .is_some_and(|(owner, _)| *owner == generation)
        {
            *writer = None;
        }
    }
}

fn kill_child(inner: &Inner) {
    let Ok(mut slot) = inner.child.lock() else {
        return;
    };
    if let Some((_, mut child)) = slot.take() {
        if child.try_wait().ok().flatten().is_none() {
            let _ = child.kill();
        }
        let _ = child.wait();
    }
}

fn kill_child_for(inner: &Inner, generation: u64) {
    let Ok(mut slot) = inner.child.lock() else {
        return;
    };
    if slot.as_ref().is_some_and(|(owner, _)| *owner == generation) {
        if let Some((_, mut child)) = slot.take() {
            if child.try_wait().ok().flatten().is_none() {
                let _ = child.kill();
            }
            let _ = child.wait();
        }
    }
}

fn poll_child_exit(inner: &Inner, generation: u64) -> Result<Option<Option<i32>>, String> {
    let mut slot = inner
        .child
        .lock()
        .map_err(|_| "Cassette could not inspect the Soloist process.".to_string())?;
    let Some((owner, child)) = slot.as_mut() else {
        return Ok(None);
    };
    if *owner != generation {
        return Ok(None);
    }
    child
        .try_wait()
        .map(|status| status.map(|status| status.code()))
        .map_err(|error| format!("Cassette could not monitor Soloist: {error}"))
}

fn take_child_exit(inner: &Inner, generation: u64) -> Result<Option<Option<i32>>, String> {
    let mut slot = inner
        .child
        .lock()
        .map_err(|_| "Cassette could not inspect the Soloist process.".to_string())?;
    let Some((owner, child)) = slot.as_mut() else {
        return Ok(None);
    };
    if *owner != generation {
        return Ok(None);
    }
    match child
        .try_wait()
        .map_err(|error| format!("Cassette could not monitor Soloist: {error}"))?
    {
        Some(status) => {
            let code = status.code();
            slot.take();
            Ok(Some(code))
        }
        None => Ok(None),
    }
}

fn monitor_child(
    inner: Arc<Inner>,
    generation: u64,
    session_running: Arc<AtomicBool>,
    wake_stream: TcpStream,
) {
    thread::spawn(move || {
        while session_running.load(Ordering::SeqCst) && is_current(&inner, generation) {
            match poll_child_exit(&inner, generation) {
                Ok(Some(code)) => {
                    let should_wake = if let Ok(mut exit_status) = inner.exit_status.lock() {
                        if session_running.load(Ordering::SeqCst) && is_current(&inner, generation)
                        {
                            *exit_status = Some((generation, code));
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if should_wake {
                        session_running.store(false, Ordering::SeqCst);
                        let _ = wake_stream.shutdown(std::net::Shutdown::Both);
                    }
                    break;
                }
                Ok(None) => thread::sleep(Duration::from_millis(300)),
                Err(_) => {
                    let should_wake = if let Ok(mut exit_status) = inner.exit_status.lock() {
                        if session_running.load(Ordering::SeqCst) && is_current(&inner, generation)
                        {
                            *exit_status = Some((generation, None));
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if should_wake {
                        session_running.store(false, Ordering::SeqCst);
                        let _ = wake_stream.shutdown(std::net::Shutdown::Both);
                    }
                    break;
                }
            }
        }
    });
}

fn take_recorded_child_exit(inner: &Inner, generation: u64) -> Option<Option<i32>> {
    let mut exit_status = inner.exit_status.lock().ok()?;
    if exit_status
        .as_ref()
        .is_some_and(|(owner, _)| *owner == generation)
    {
        exit_status.take().map(|(_, code)| code)
    } else {
        None
    }
}

fn supervise(app: AppHandle, inner: Arc<Inner>, generation: u64) -> Result<(), String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Cassette could not locate its app data folder: {error}"))?;

    // An engine left behind by an earlier launch owns the data folder whether or
    // not this launch has a key, so it is ended before anything else.
    end_previous_engine(&app_data_dir);

    let key = crate::secure::soloist_key_read(&app)?
        .ok_or_else(|| "Soloist key not configured".to_string())?;
    // A build staged by the last launch is swapped in here, before any
    // process holds the executable open.
    let _ = crate::soloist_fetch::apply_staged_update(&app_data_dir);

    let configured_path = crate::soloist::read_configured_executable_path(&app)?;
    let executable = resolve_or_install(&app, &inner, &app_data_dir, configured_path.as_deref())?;
    let build_warning = check_installed_build(&app, &executable)?;

    let mut restarts = 0;
    loop {
        if !is_current(&inner, generation) {
            return Ok(());
        }

        publish(
            &app,
            &inner,
            snapshot("connecting", build_warning.as_deref()),
        );
        let (mut reader, writer, auth_state) =
            match launch(&app_data_dir, &executable, &key, &inner, generation) {
                Ok(session) => session,
                Err(error) if error.starts_with(STARTUP_EXIT_PREFIX) => {
                    restarts += 1;
                    if restarts > RESTART_LIMIT {
                        return Err(format!(
                            "{error} Cassette tried to restart Soloist {RESTART_LIMIT} times.{}",
                            engine_log_tail(&app_data_dir)
                        ));
                    }
                    publish(
                        &app,
                        &inner,
                        snapshot(
                            "connecting",
                            Some("Soloist exited during startup. Cassette is trying again."),
                        ),
                    );
                    thread::sleep(Duration::from_secs((restarts * 2) as u64));
                    continue;
                }
                Err(error) => {
                    return Err(format!("{error}{}", engine_log_tail(&app_data_dir)));
                }
            };

        {
            let mut current = inner
                .writer
                .lock()
                .map_err(|_| "Cassette could not manage the Soloist connection.".to_string())?;
            if !is_current(&inner, generation) {
                drop(current);
                kill_child_for(&inner, generation);
                return Ok(());
            }
            *current = Some((generation, Arc::clone(&writer)));
        }

        let mut current_snapshot = snapshot_from_auth(&auth_state);
        publish(&app, &inner, current_snapshot.clone());

        let monitor_stream = reader
            .try_clone()
            .map_err(|error| format!("Cassette could not monitor the Soloist socket: {error}"))?;
        let session_running = Arc::new(AtomicBool::new(true));
        monitor_child(
            Arc::clone(&inner),
            generation,
            Arc::clone(&session_running),
            monitor_stream,
        );

        let disconnect_reason = loop {
            if !is_current(&inner, generation) {
                return Ok(());
            }

            match read_message(&mut reader, &writer) {
                Ok(Some(message)) => {
                    let event: Value = serde_json::from_str(&message).map_err(|_| {
                        "Soloist sent a WebSocket message that was not valid JSON.".to_string()
                    })?;
                    if apply_event(&mut current_snapshot, &event) {
                        publish(&app, &inner, current_snapshot.clone());
                    }
                }
                Ok(None) => break "Soloist closed its WebSocket connection.".to_string(),
                Err(error) => break format!("Soloist WebSocket disconnected: {error}"),
            }
        };

        session_running.store(false, Ordering::SeqCst);
        clear_writer_for(&inner, generation);
        if !is_current(&inner, generation) {
            kill_child_for(&inner, generation);
            return Ok(());
        }

        let exit_code = match take_recorded_child_exit(&inner, generation) {
            Some(code) => code,
            None => take_child_exit(&inner, generation)?.flatten(),
        };
        kill_child_for(&inner, generation);
        if exit_code == Some(10) {
            return Err(
                "This Soloist build has expired. Download the current Windows x64 build from Spotify."
                    .to_string(),
            );
        }

        restarts += 1;
        if restarts > RESTART_LIMIT {
            return Err(format!(
                "{disconnect_reason} Cassette tried to restart Soloist {RESTART_LIMIT} times."
            ));
        }

        publish(
            &app,
            &inner,
            snapshot(
                "connecting",
                Some("Soloist disconnected. Cassette is trying to restart it."),
            ),
        );
        let delay = Duration::from_secs((restarts * 2) as u64);
        let deadline = Instant::now() + delay;
        while Instant::now() < deadline {
            if !is_current(&inner, generation) {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
}

/// Find the Soloist executable, fetching Spotify's current build when the
/// machine has none and the user has not pointed Cassette at their own copy.
fn resolve_or_install(
    app: &AppHandle,
    inner: &Arc<Inner>,
    app_data_dir: &Path,
    configured: Option<&Path>,
) -> Result<PathBuf, String> {
    match crate::soloist::resolve_executable(configured, app_data_dir) {
        Ok(path) => Ok(path),
        Err(error) if configured.is_some() => Err(error),
        Err(error) if crate::soloist_fetch::download_declined(app_data_dir) => Err(format!(
            "{error} The Soloist download was turned down at install time. You can download it from Settings."
        )),
        // Nothing is downloaded until somebody has said yes. A silent install
        // and an MSI install record no answer, so this is where they land, and
        // the interface has to ask instead of the app fetching on its own.
        Err(error)
            if crate::soloist_fetch::download_consent(app_data_dir)
                == crate::soloist_fetch::DownloadConsent::NotAsked =>
        {
            Err(format!(
                "{error} Cassette has not been asked whether it may download Spotify Soloist, so it has not downloaded it. Use Download Soloist in Settings to fetch it."
            ))
        }
        Err(error) => {
            // The first download can take minutes. Say so, so the interface
            // holds the decision open instead of timing out and dropping to the
            // SDK while the engine is still arriving.
            let mut state = snapshot(
                "connecting",
                Some("Downloading Spotify Soloist from Spotify. This happens once."),
            );
            state["downloading"] = serde_json::json!(true);
            publish(app, inner, state);
            crate::soloist_fetch::ensure_installed(app_data_dir, false)
                .map_err(|download_error| format!("{error} {download_error}"))
        }
    }
}

/// Read the installed build and refuse an expired one before launch.
///
/// Spotify expires every Soloist build 90 days after its build date, and an
/// expired daemon exits with code 10, which reads as a crash. Catching the
/// expiry here means the user is told what expired and where to get a current
/// build, instead of watching playback stop for no visible reason.
fn check_installed_build(app: &AppHandle, executable: &Path) -> Result<Option<String>, String> {
    let build = match crate::soloist::read_build_info(executable) {
        Ok(build) => build,
        // A build whose version cannot be read still gets to run. Soloist's own
        // exit code 10 remains the backstop for that case.
        Err(_) => return Ok(None),
    };
    let days_remaining = build.days_remaining(crate::soloist::today_in_days());
    let _ = crate::soloist::record_build(app, &build, days_remaining);

    let Some(days) = days_remaining else {
        return Ok(None);
    };

    if days < 0 {
        let message = format!(
            "This Spotify Soloist build expired {} days ago (build date {}). Download the current Windows x64 build from Spotify and replace the installed executable: {}",
            days.abs(),
            build.build_date.as_deref().unwrap_or("unknown"),
            SOLOIST_DOWNLOAD_URL
        );
        return Err(message);
    }

    if days <= crate::soloist::BUILD_WARNING_DAYS {
        let when = match days {
            0 => "today".to_string(),
            1 => "in 1 day".to_string(),
            days => format!("in {days} days"),
        };
        let message = format!(
            "This Spotify Soloist build expires {when}. Download a newer Windows x64 build from Spotify before playback stops working: {}",
            SOLOIST_DOWNLOAD_URL
        );
        return Ok(Some(message));
    }

    Ok(None)
}

/// Start Soloist, using the key already in its data folder first.
///
/// Provisioning on every launch was wrong: an engine that already holds a valid
/// key starts without it, and a failed provisioning then stopped an engine that
/// would have run. Only when the engine will not come up without a key does
/// Cassette write one, and only then can provisioning failure be fatal.
fn launch(
    app_data_dir: &Path,
    executable: &Path,
    key: &str,
    inner: &Inner,
    generation: u64,
) -> Result<(TcpStream, Arc<WsWriter>, Value), String> {
    let manual = crate::soloist_fetch::manual_key(app_data_dir);
    // A key the person just saved has to reach the engine. Otherwise the engine
    // keeps using the key it already holds and the change appears to do nothing.
    //
    // The mark is read here and cleared only once the engine has actually
    // signed in. Clearing it on the attempt was what left a dead engine looking
    // healthy: the key was written, the engine started, Spotify refused the key,
    // and no later start ever tried again.
    let provisioning = !manual && inner.key_changed.load(Ordering::SeqCst);
    if provisioning {
        let data_dir = app_data_dir.join("soloist").join("data");
        provision_with_retry(app_data_dir, executable, &data_dir, key).map_err(|error| {
            format!(
                "{error} The key can be set by hand; Settings shows the command and where it goes."
            )
        })?;
    }
    let session = match launch_once(app_data_dir, executable, key, inner, generation, false) {
        Ok(session) => Ok(session),
        Err(error) if manual || !error.starts_with(STARTUP_EXIT_PREFIX) => Err(error),
        Err(first) => {
            eprintln!("Cassette is writing the Soloist key, then trying the engine again.");
            let data_dir = app_data_dir.join("soloist").join("data");
            provision_with_retry(app_data_dir, executable, &data_dir, key)
                .map_err(|error| {
                    format!(
                        "{error} The key can be set by hand; Settings shows the command and where it goes."
                    )
                })?;
            launch_once(app_data_dir, executable, key, inner, generation, false)
                .map_err(|second| format!("{second} (the first attempt: {first})"))
        }
    }?;

    if provisioning {
        if !signed_in(&session.2) {
            // The engine came up and Spotify would not take the key. Say so
            // instead of leaving a running engine that never plays, and keep the
            // mark so the next start writes the key again.
            return Err("Soloist started, but Spotify has not signed it in.".to_string());
        }
        inner.key_changed.store(false, Ordering::SeqCst);
    }

    Ok(session)
}

/// The last few lines the engine printed on its last start, with anything that
/// looks like a credential removed.
///
/// A refused key and a machine with no route to Spotify look identical from
/// here: both end with an engine that is not signed in. The engine's own words
/// are the difference, and they are the only evidence there is.
fn engine_log_tail(app_data_dir: &Path) -> String {
    let path = app_data_dir.join("soloist").join(ENGINE_LOG_FILE);
    let Ok(text) = std::fs::read_to_string(&path) else {
        return String::new();
    };
    let lines: Vec<String> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(redact_tokens)
        .collect();
    let start = lines.len().saturating_sub(3);
    let tail = &lines[start..];
    if tail.is_empty() {
        return String::new();
    }
    let said = tail.join(" / ");
    format!(
        " {} The engine said: {said}",
        classify_engine_failure(&said)
    )
}

/// A refused key and a blocked network need different fixes, so say which one
/// the engine's own words point at.
fn classify_engine_failure(said: &str) -> &'static str {
    let said = said.to_ascii_lowercase();
    const NETWORK: [&str; 9] = [
        "dns",
        "resolve",
        "connect",
        "timeout",
        "timed out",
        "network",
        "unreachable",
        "handshake",
        "proxy",
    ];
    if NETWORK.iter().any(|word| said.contains(word)) {
        "Cassette could not reach Spotify from the engine, which is a network, firewall or proxy problem on this machine."
    } else {
        "Spotify did not accept the key, so this needs a new key rather than a network fix."
    }
}

/// Remove anything long enough to be a credential before it reaches a message.
fn redact_tokens(line: &str) -> String {
    line.split_whitespace()
        .map(|word| {
            let long = word.len() >= 24;
            let shaped = word.chars().all(|character| {
                character.is_ascii_alphanumeric() || character == '-' || character == '_'
            });
            if long && shaped {
                "[redacted]".to_string()
            } else {
                word.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whether the engine's own first message says it is signed in.
fn signed_in(auth_state: &Value) -> bool {
    auth_state["logged_in"].as_bool().unwrap_or(false)
}

fn launch_once(
    app_data_dir: &Path,
    executable: &Path,
    key: &str,
    inner: &Inner,
    generation: u64,
    provision: bool,
) -> Result<(TcpStream, Arc<WsWriter>, Value), String> {
    let soloist_root = app_data_dir.join("soloist");
    let data_dir = soloist_root.join("data");
    let cache_dir = soloist_root.join("cache");
    std::fs::create_dir_all(&data_dir)
        .map_err(|error| format!("Cassette could not create Soloist's data folder: {error}"))?;
    std::fs::create_dir_all(&cache_dir)
        .map_err(|error| format!("Cassette could not create Soloist's cache folder: {error}"))?;

    if provision {
        provision_api_key(executable, &data_dir, key)?;
    }

    if !is_current(inner, generation) {
        return Err("Soloist startup was cancelled.".to_string());
    }

    for name in ["ws.addr", "ws.port"] {
        let path = data_dir.join(name);
        match std::fs::remove_file(path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => {
                return Err(format!(
                    "Cassette could not clear Soloist's previous endpoint file: {error}"
                ));
            }
        }
    }

    {
        let mut slot = inner
            .child
            .lock()
            .map_err(|_| "Cassette could not manage the Soloist process.".to_string())?;
        if !is_current(inner, generation) {
            return Err("Soloist startup was cancelled.".to_string());
        }
        let mut command = crate::soloist::hidden_command(executable);
        command
            .arg("--device-name")
            .arg(DEVICE_NAME)
            .arg("--data-dir")
            .arg(&data_dir)
            .arg("--cache-dir")
            .arg(&cache_dir)
            .arg("--ws")
            .arg("127.0.0.1:0")
            .stdin(Stdio::null())
            .stdout(Stdio::null());
        // The engine's own output is kept, not discarded: when it starts and
        // does not play, its last lines are the difference between "Spotify
        // refused this key" and "this machine cannot reach Spotify".
        match std::fs::File::create(app_data_dir.join("soloist").join(ENGINE_LOG_FILE)) {
            Ok(file) => {
                command.stderr(Stdio::from(file));
            }
            Err(_) => {
                command.stderr(Stdio::null());
            }
        }
        let child = command
            .spawn()
            .map_err(|error| format!("Cassette could not start Soloist: {error}"))?;
        remember_engine(app_data_dir, child.id());
        *slot = Some((generation, child));
    }

    let endpoint = wait_for_endpoint(&data_dir, inner, generation)?;
    let (reader, writer, first_event) = connect_and_validate(endpoint)?;
    validate_auth_state(&first_event)?;
    Ok((reader, writer, first_event))
}

fn provision_api_key(executable: &Path, data_dir: &Path, key: &str) -> Result<(), String> {
    let mut child = crate::soloist::hidden_command(executable)
        .arg("setup-api-key")
        .arg("--data-dir")
        .arg(data_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Cassette could not run Soloist key provisioning: {error}"))?;

    let write_result = (|| {
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Cassette could not open Soloist's provisioning input.".to_string())?;
        stdin
            .write_all(key.as_bytes())
            .and_then(|_| stdin.write_all(b"\n"))
            .map_err(|error| format!("Cassette could not send the key to Soloist: {error}"))
    })();

    if let Err(error) = write_result {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error);
    }

    // A child that waits on input that never comes would hang the save with no
    // error and no window to close, so the wait is bounded and the process is
    // killed rather than left behind.
    let deadline = Instant::now() + KEY_PROVISION_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "Soloist did not finish setting up the key within {} seconds, so it was stopped. Nothing was saved.",
                    KEY_PROVISION_TIMEOUT.as_secs()
                ));
            }
            Ok(None) => thread::sleep(Duration::from_millis(50)),
            Err(error) => {
                let _ = child.kill();
                return Err(format!(
                    "Cassette could not finish Soloist key provisioning: {error}"
                ));
            }
        }
    }

    let output = child
        .wait_with_output()
        .map_err(|error| format!("Cassette could not finish Soloist key provisioning: {error}"))?;
    if !output.status.success() {
        let details = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let details = details.replace(key, "[redacted]");
        let reason = if details.is_empty() {
            format!("exit code {:?}", output.status.code())
        } else {
            details
        };
        return Err(format!("Soloist API-key provisioning failed: {reason}"));
    }
    Ok(())
}

fn wait_for_endpoint(
    data_dir: &Path,
    inner: &Inner,
    generation: u64,
) -> Result<SocketAddr, String> {
    let address_file = data_dir.join("ws.addr");
    let port_file = data_dir.join("ws.port");
    let deadline = Instant::now() + STARTUP_TIMEOUT;

    while Instant::now() < deadline {
        if !is_current(inner, generation) {
            return Err("Soloist startup was cancelled.".to_string());
        }
        if let Some(exit_code) = take_child_exit(inner, generation)? {
            return Err(match exit_code {
                Some(10) => {
                    "This Soloist build has expired. Download the current Windows x64 build from Spotify."
                        .to_string()
                }
                Some(code) => format!(
                    "Soloist exited before its WebSocket API became available (exit code {code})."
                ),
                None => "Soloist exited before its WebSocket API became available.".to_string(),
            });
        }

        if address_file.is_file() && port_file.is_file() {
            let address = std::fs::read_to_string(&address_file).map_err(|error| {
                format!("Cassette could not read Soloist's ws.addr file: {error}")
            })?;
            let port = std::fs::read_to_string(&port_file).map_err(|error| {
                format!("Cassette could not read Soloist's ws.port file: {error}")
            })?;
            let ip: IpAddr = address
                .trim()
                .parse()
                .map_err(|_| "Soloist wrote an invalid WebSocket address.".to_string())?;
            if !ip.is_loopback() {
                return Err(format!(
                    "Cassette rejected Soloist's WebSocket address because it is not loopback: {ip}."
                ));
            }
            let port: u16 = port
                .trim()
                .parse()
                .map_err(|_| "Soloist wrote an invalid WebSocket port.".to_string())?;
            if port == 0 {
                return Err(
                    "Soloist wrote port 0 instead of its assigned WebSocket port.".to_string(),
                );
            }
            return Ok(SocketAddr::new(ip, port));
        }

        thread::sleep(Duration::from_millis(100));
    }

    Err("Soloist did not publish ws.addr and ws.port before the startup timeout.".to_string())
}

fn connect_and_validate(endpoint: SocketAddr) -> Result<(TcpStream, Arc<WsWriter>, Value), String> {
    if !endpoint.ip().is_loopback() {
        return Err("Cassette refused a non-loopback Soloist endpoint.".to_string());
    }

    let mut stream =
        TcpStream::connect_timeout(&endpoint, Duration::from_secs(3)).map_err(|error| {
            format!("Cassette could not connect to Soloist's local WebSocket: {error}")
        })?;
    stream
        .set_nodelay(true)
        .map_err(|error| format!("Cassette could not configure the Soloist socket: {error}"))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .map_err(|error| {
            format!("Cassette could not configure the Soloist socket timeout: {error}")
        })?;

    let mut nonce = [0u8; 16];
    fill_random(&mut nonce)?;
    let websocket_key = base64_encode(&nonce);
    let expected_accept = base64_encode(&sha1(
        format!("{websocket_key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes(),
    ));

    let request = format!(
        "GET / HTTP/1.1\r\nHost: {endpoint}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {websocket_key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).map_err(|error| {
        format!("Cassette could not begin the Soloist WebSocket handshake: {error}")
    })?;

    let response = read_http_headers(&mut stream)?;
    let mut lines = response.split("\r\n");
    let status = lines.next().unwrap_or_default();
    if !status.contains(" 101 ") {
        return Err(format!(
            "The service at Soloist's discovered endpoint did not accept a WebSocket upgrade ({status})."
        ));
    }

    let accept = lines.find_map(|line| {
        let (name, value) = line.split_once(':')?;
        if name.eq_ignore_ascii_case("sec-websocket-accept") {
            Some(value.trim())
        } else {
            None
        }
    });
    if accept != Some(expected_accept.as_str()) {
        return Err(
            "The service at Soloist's discovered endpoint returned an invalid WebSocket handshake."
                .to_string(),
        );
    }

    let writer_stream = stream
        .try_clone()
        .map_err(|error| format!("Cassette could not retain the Soloist WebSocket: {error}"))?;
    let writer = Arc::new(WsWriter {
        stream: Mutex::new(writer_stream),
    });

    let first_message = read_message(&mut stream, &writer)?
        .ok_or_else(|| "Soloist closed the socket before sending auth_state.".to_string())?;
    let first_event: Value = serde_json::from_str(&first_message)
        .map_err(|_| "The service at Soloist's endpoint did not send valid JSON.".to_string())?;
    stream
        .set_read_timeout(None)
        .map_err(|error| format!("Cassette could not clear the Soloist socket timeout: {error}"))?;

    Ok((stream, writer, first_event))
}

fn validate_auth_state(event: &Value) -> Result<(), String> {
    if event.get("type").and_then(Value::as_str) != Some("auth_state")
        || event.get("logged_in").and_then(Value::as_bool).is_none()
        || event.get("is_active").and_then(Value::as_bool).is_none()
        || event.get("device_name").and_then(Value::as_str) != Some(DEVICE_NAME)
    {
        return Err(
            "The service at Soloist's endpoint did not identify itself with a valid auth_state event."
                .to_string(),
        );
    }
    Ok(())
}

fn read_http_headers(stream: &mut TcpStream) -> Result<String, String> {
    let mut bytes = Vec::with_capacity(1024);
    let mut tail = [0u8; 4];
    loop {
        let mut byte = [0u8; 1];
        stream.read_exact(&mut byte).map_err(|error| {
            format!("Cassette could not complete the WebSocket handshake: {error}")
        })?;
        bytes.push(byte[0]);
        tail.rotate_left(1);
        tail[3] = byte[0];
        if tail == *b"\r\n\r\n" {
            break;
        }
        if bytes.len() > 8192 {
            return Err("Soloist's WebSocket handshake response was too large.".to_string());
        }
    }
    String::from_utf8(bytes)
        .map_err(|_| "Soloist's WebSocket handshake response was not valid text.".to_string())
}

impl WsWriter {
    fn send_text(&self, text: &str) -> Result<(), String> {
        let mut stream = self
            .stream
            .lock()
            .map_err(|_| "Cassette could not write to the Soloist socket.".to_string())?;
        write_client_frame(&mut stream, 0x1, text.as_bytes())
            .map_err(|error| format!("Cassette could not send a Soloist command: {error}"))
    }

    fn send_control(&self, opcode: u8, payload: &[u8]) -> Result<(), String> {
        let mut stream = self
            .stream
            .lock()
            .map_err(|_| "Cassette could not write to the Soloist socket.".to_string())?;
        write_client_frame(&mut stream, opcode, payload)
            .map_err(|error| format!("Cassette could not respond to Soloist: {error}"))
    }
}

fn write_client_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> std::io::Result<()> {
    let mut mask = [0u8; 4];
    fill_random(&mut mask)
        .map_err(|_| std::io::Error::other("failed to generate WebSocket masking key"))?;
    let mut frame = Vec::with_capacity(payload.len() + 14);
    frame.push(0x80 | (opcode & 0x0f));

    match payload.len() {
        length @ 0..=125 => frame.push(0x80 | length as u8),
        length @ 126..=65535 => {
            frame.push(0x80 | 126);
            frame.extend_from_slice(&(length as u16).to_be_bytes());
        }
        length => {
            frame.push(0x80 | 127);
            frame.extend_from_slice(&(length as u64).to_be_bytes());
        }
    }

    frame.extend_from_slice(&mask);
    frame.extend(
        payload
            .iter()
            .enumerate()
            .map(|(index, byte)| *byte ^ mask[index % 4]),
    );
    stream.write_all(&frame)
}

fn read_message(stream: &mut TcpStream, writer: &WsWriter) -> Result<Option<String>, String> {
    let mut message: Option<Vec<u8>> = None;

    loop {
        let mut header = [0u8; 2];
        stream
            .read_exact(&mut header)
            .map_err(|error| format!("socket read failed: {error}"))?;

        let fin = header[0] & 0x80 != 0;
        let opcode = header[0] & 0x0f;
        let masked = header[1] & 0x80 != 0;
        let mut length = (header[1] & 0x7f) as u64;

        if length == 126 {
            let mut extended = [0u8; 2];
            stream
                .read_exact(&mut extended)
                .map_err(|error| error.to_string())?;
            length = u16::from_be_bytes(extended) as u64;
        } else if length == 127 {
            let mut extended = [0u8; 8];
            stream
                .read_exact(&mut extended)
                .map_err(|error| error.to_string())?;
            length = u64::from_be_bytes(extended);
        }

        if length > MAX_FRAME_SIZE as u64 {
            return Err(
                "Soloist sent a WebSocket frame larger than the allowed limit.".to_string(),
            );
        }

        let mut mask = [0u8; 4];
        if masked {
            stream
                .read_exact(&mut mask)
                .map_err(|error| error.to_string())?;
        }
        let mut payload = vec![0u8; length as usize];
        stream
            .read_exact(&mut payload)
            .map_err(|error| format!("socket payload read failed: {error}"))?;
        if masked {
            for (index, byte) in payload.iter_mut().enumerate() {
                *byte ^= mask[index % 4];
            }
        }

        match opcode {
            0x8 => return Ok(None),
            0x9 => {
                writer.send_control(0xA, &payload)?;
                continue;
            }
            0xA => continue,
            0x1 if message.is_none() => message = Some(payload),
            0x0 => {
                let Some(current) = message.as_mut() else {
                    return Err("Soloist sent an unexpected continuation frame.".to_string());
                };
                current.extend_from_slice(&payload);
            }
            _ => return Err("Soloist sent an unsupported WebSocket frame.".to_string()),
        }

        if message
            .as_ref()
            .is_some_and(|value| value.len() > MAX_FRAME_SIZE)
        {
            return Err(
                "Soloist sent a WebSocket message larger than the allowed limit.".to_string(),
            );
        }

        if fin {
            let bytes = message
                .take()
                .ok_or_else(|| "Soloist sent an empty WebSocket message.".to_string())?;
            return String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "Soloist sent a non-UTF-8 WebSocket message.".to_string());
        }
    }
}

fn apply_event(snapshot: &mut Value, event: &Value) -> bool {
    match event.get("type").and_then(Value::as_str) {
        Some("auth_state") => {
            let logged_in = event["logged_in"].as_bool().unwrap_or(false);
            let active = event["is_active"].as_bool().unwrap_or(false);
            let device_name = event["device_name"].as_str().unwrap_or(DEVICE_NAME);
            snapshot["connection"] = json!(if logged_in { "ready" } else { "signed-out" });
            snapshot["endpointValidated"] = json!(true);
            snapshot["activeDevice"] = if active {
                json!({ "name": device_name, "isLocal": true })
            } else {
                Value::Null
            };
            if !logged_in {
                snapshot["track"] = Value::Null;
                snapshot["playing"] = json!(false);
                snapshot["positionMs"] = json!(0);
                snapshot["positionTimestampMs"] = Value::Null;
                snapshot["positionSpeed"] = json!(1.0);
                snapshot["durationMs"] = json!(0);
            }
            if let Some(object) = snapshot.as_object_mut() {
                object.remove("message");
            }
            true
        }
        Some("playback_state") => {
            apply_playback_state(snapshot, event);
            snapshot["pending"] = json!(false);
            true
        }
        Some("track_changed") => {
            let mut next_track = track_from_entity(&event["item"]);
            preserve_track_fields(snapshot, &mut next_track);
            snapshot["track"] = next_track;
            snapshot["positionMs"] = json!(0);
            snapshot["positionTimestampMs"] = Value::Null;
            snapshot["positionSpeed"] = json!(1.0);
            snapshot["durationMs"] = json!(snapshot["track"]["durationMs"].as_u64().unwrap_or(0));
            snapshot["pending"] = json!(false);
            true
        }
        Some("playback_changed") => {
            let status = event["status"].as_str().unwrap_or("idle");
            snapshot["playing"] = json!(status == "playing" || status == "buffering");
            snapshot["pending"] = json!(false);
            true
        }
        Some("position_sync") => {
            if apply_position(snapshot, &event["position"]) {
                snapshot["pending"] = json!(false);
                true
            } else {
                false
            }
        }
        Some("volume_changed") => {
            if let Some(volume) = event["volume"].as_f64() {
                snapshot["volume"] = json!((volume / 100.0).clamp(0.0, 1.0));
                snapshot["pending"] = json!(false);
                true
            } else {
                false
            }
        }
        Some("device_changed") => {
            let active = event["is_active"].as_bool().unwrap_or(false);
            snapshot["pending"] = json!(false);
            let device_name = event["device_name"].as_str().unwrap_or(DEVICE_NAME);
            snapshot["activeDevice"] = if active {
                json!({ "name": device_name, "isLocal": true })
            } else {
                Value::Null
            };
            true
        }
        Some("options_changed") => {
            apply_options(snapshot, &event["options"]);
            snapshot["pending"] = json!(false);
            true
        }
        Some("command_result") => {
            snapshot["pending"] = json!(false);
            true
        }
        Some("queue_changed") => {
            snapshot["pending"] = json!(false);
            true
        }
        Some("error") => {
            if let Some(message) = event["message"].as_str() {
                snapshot["pending"] = json!(false);
                snapshot["message"] = json!(message);
                true
            } else {
                false
            }
        }
        _ => false,
    }
}

fn apply_position(snapshot: &mut Value, position: &Value) -> bool {
    let Some(position_ms) = position.get("position_ms").and_then(Value::as_u64) else {
        return false;
    };
    snapshot["positionMs"] = json!(position_ms);
    snapshot["positionTimestampMs"] = position
        .get("timestamp_ms")
        .and_then(Value::as_u64)
        .map(|timestamp| json!(timestamp))
        .unwrap_or(Value::Null);
    if let Some(speed) = position.get("speed").and_then(Value::as_f64) {
        if speed.is_finite() && speed >= 0.0 {
            snapshot["positionSpeed"] = json!(speed);
        }
    }
    true
}

fn apply_playback_state(snapshot: &mut Value, event: &Value) {
    let status = event["status"].as_str().unwrap_or("idle");
    snapshot["playing"] = json!(status == "playing" || status == "buffering");
    let mut next_track = track_from_entity(&event["item"]);
    preserve_track_fields(snapshot, &mut next_track);
    let previous_track_id = snapshot["track"]["id"].as_str();
    let next_track_id = next_track["id"].as_str();
    if previous_track_id != next_track_id {
        snapshot["positionMs"] = json!(0);
        snapshot["positionTimestampMs"] = Value::Null;
        snapshot["positionSpeed"] = json!(1.0);
    }
    apply_position(snapshot, &event["position"]);
    if let Some(volume) = event["volume"].as_f64() {
        snapshot["volume"] = json!((volume / 100.0).clamp(0.0, 1.0));
    }
    if let Some(active) = event["is_active"].as_bool() {
        if active {
            let name = snapshot["activeDevice"]["name"]
                .as_str()
                .unwrap_or(DEVICE_NAME);
            snapshot["activeDevice"] = json!({ "name": name, "isLocal": true });
        } else {
            snapshot["activeDevice"] = Value::Null;
        }
    }
    snapshot["track"] = next_track;
    snapshot["durationMs"] = json!(snapshot["track"]["durationMs"].as_u64().unwrap_or(0));
    snapshot["pending"] = json!(false);
    apply_options(snapshot, &event["options"]);
}

fn apply_options(snapshot: &mut Value, options: &Value) {
    if let Some(shuffle) = options["shuffle"].as_bool() {
        snapshot["shuffle"] = json!(shuffle);
    }
    match options["repeat"].as_str() {
        Some("context") => snapshot["repeat"] = json!("all"),
        Some("track") => snapshot["repeat"] = json!("one"),
        Some("off") => snapshot["repeat"] = json!("off"),
        _ => {}
    }
}

fn snapshot_from_auth(event: &Value) -> Value {
    let logged_in = event["logged_in"].as_bool().unwrap_or(false);
    let mut value = snapshot(if logged_in { "ready" } else { "signed-out" }, None);
    value["endpointValidated"] = json!(true);
    if event["is_active"].as_bool().unwrap_or(false) {
        let name = event["device_name"].as_str().unwrap_or(DEVICE_NAME);
        value["activeDevice"] = json!({ "name": name, "isLocal": true });
    }
    value
}

fn track_from_entity(entity: &Value) -> Value {
    if !entity.is_object() || entity.as_object().is_some_and(|map| map.is_empty()) {
        return Value::Null;
    }

    let name = entity["decorations"]["identity"]["name"]
        .as_str()
        .unwrap_or("Unknown track");
    let id = entity["uri"].as_str().unwrap_or_default();
    let duration = entity["decorations"]["playback"]["duration_ms"]
        .as_u64()
        .unwrap_or(0);

    let artist = entity["creators"]
        .as_array()
        .map(|creators| {
            creators
                .iter()
                .filter_map(|creator| {
                    creator["entity"]["decorations"]["identity"]["name"]
                        .as_str()
                        .map(str::to_string)
                })
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();

    let album_entity = &entity["decorations"]["parent"]["entity"];
    let album = album_entity["decorations"]["identity"]["name"]
        .as_str()
        .unwrap_or_default();
    let album_id = album_entity["uri"].as_str();
    let artwork = entity["decorations"]["visual_identity"]["cover"]
        .as_array()
        .and_then(|images| {
            // The system media panel draws this large, so the widest cover
            // Spotify offers is the one to hand it.
            let widest = images
                .iter()
                .max_by_key(|image| image["width"].as_u64().unwrap_or(0));
            match widest {
                Some(image) if image["width"].as_u64().is_some() => Some(image),
                _ => images.first(),
            }
        })
        .and_then(|image| image["url"].as_str());

    let mut track = json!({
        "id": id,
        "title": name,
        "artist": artist,
        "album": album,
        "durationMs": duration
    });
    // The entity may carry the fuller web-API shape; pass those fields through
    // when it does. Dropping them made the lyrics lookup fall back to title
    // and artist alone even when they were known.
    let isrc = entity["external_ids"]["isrc"]
        .as_str()
        .filter(|value| !value.trim().is_empty())
        .or_else(|| {
            entity["isrc"]
                .as_str()
                .filter(|value| !value.trim().is_empty())
        });
    if let Some(isrc) = isrc {
        track["isrc"] = json!(isrc.trim());
    }
    if let Some(disc) = entity["disc_number"].as_u64().filter(|disc| *disc >= 1) {
        track["discNumber"] = json!(disc);
    }
    if let Some(popularity) = entity["popularity"]
        .as_f64()
        .filter(|value| value.is_finite())
    {
        // Popularity is a whole number on the wire; keep it one.
        track["popularity"] =
            if popularity.fract() == 0.0 && (0.0..=u64::MAX as f64).contains(&popularity) {
                json!(popularity as u64)
            } else {
                json!(popularity)
            };
    }
    let spotify_url = entity["external_urls"]["spotify"]
        .as_str()
        .or_else(|| entity["spotifyUrl"].as_str())
        .filter(|url| {
            url.starts_with("https://open.spotify.com/") && !url.chars().any(char::is_whitespace)
        });
    if let Some(url) = spotify_url {
        track["spotifyUrl"] = json!(url);
    }
    if let Some(album_id) = album_id {
        track["albumId"] = json!(album_id);
    }
    if let Some(artwork) = artwork {
        track["artworkUrl"] = json!(artwork);
    }
    track
}

/**
 * A later event describing the same track more thinly must not strip fields
 * an earlier one supplied (isrc, discNumber, spotifyUrl, popularity). Fields
 * the new description lacks are carried over from the snapshot's track when
 * the id is the same recording; a different track is left alone.
 */
fn preserve_track_fields(snapshot: &Value, next_track: &mut Value) {
    let previous_id = snapshot["track"]["id"].as_str().map(str::to_string);
    let next_id = next_track["id"].as_str().map(str::to_string);
    if previous_id.is_none() || previous_id != next_id {
        return;
    }
    let Some(previous) = snapshot["track"].as_object() else {
        return;
    };
    let Some(next) = next_track.as_object_mut() else {
        return;
    };
    for field in ["isrc", "discNumber", "spotifyUrl", "popularity"] {
        if !next.contains_key(field) {
            if let Some(value) = previous.get(field) {
                next.insert(field.to_string(), value.clone());
            }
        }
    }
}

fn fill_random(bytes: &mut [u8]) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::ffi::c_void;
        #[link(name = "bcrypt")]
        extern "system" {
            fn BCryptGenRandom(
                algorithm: *mut c_void,
                buffer: *mut u8,
                buffer_size: u32,
                flags: u32,
            ) -> i32;
        }
        const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x00000002;
        let result = unsafe {
            BCryptGenRandom(
                std::ptr::null_mut(),
                bytes.as_mut_ptr(),
                bytes.len() as u32,
                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            )
        };
        if result < 0 {
            return Err("Windows could not generate WebSocket handshake randomness.".to_string());
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let mut source = std::fs::File::open("/dev/urandom")
            .map_err(|error| format!("Could not open the system random source: {error}"))?;
        source
            .read_exact(bytes)
            .map_err(|error| format!("Could not read system randomness: {error}"))
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut output = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let a = chunk[0];
        let b = *chunk.get(1).unwrap_or(&0);
        let c = *chunk.get(2).unwrap_or(&0);
        output.push(TABLE[(a >> 2) as usize] as char);
        output.push(TABLE[(((a & 0x03) << 4) | (b >> 4)) as usize] as char);
        output.push(if chunk.len() > 1 {
            TABLE[(((b & 0x0f) << 2) | (c >> 6)) as usize] as char
        } else {
            '='
        });
        output.push(if chunk.len() > 2 {
            TABLE[(c & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    output
}

fn sha1(input: &[u8]) -> [u8; 20] {
    let mut message = input.to_vec();
    let bit_len = (message.len() as u64).wrapping_mul(8);
    message.push(0x80);
    while message.len() % 64 != 56 {
        message.push(0);
    }
    message.extend_from_slice(&bit_len.to_be_bytes());

    let mut h0 = 0x67452301u32;
    let mut h1 = 0xEFCDAB89u32;
    let mut h2 = 0x98BADCFEu32;
    let mut h3 = 0x10325476u32;
    let mut h4 = 0xC3D2E1F0u32;

    let (blocks, remainder) = message.as_chunks::<64>();
    debug_assert!(remainder.is_empty());

    for chunk in blocks {
        let mut words = [0u32; 80];
        let (byte_words, remainder) = chunk.as_chunks::<4>();
        debug_assert!(remainder.is_empty());
        for (index, word) in byte_words.iter().enumerate() {
            words[index] = u32::from_be_bytes(*word);
        }
        for index in 16..80 {
            words[index] =
                (words[index - 3] ^ words[index - 8] ^ words[index - 14] ^ words[index - 16])
                    .rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (index, word) in words.iter().enumerate() {
            let (function, constant) = match index {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let next = a
                .rotate_left(5)
                .wrapping_add(function)
                .wrapping_add(e)
                .wrapping_add(constant)
                .wrapping_add(*word);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = next;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut digest = [0u8; 20];
    for (index, word) in [h0, h1, h2, h3, h4].iter().enumerate() {
        digest[index * 4..index * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    digest
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_matches_the_websocket_example_digest() {
        assert_eq!(
            base64_encode(&sha1(
                b"dGhlIHNhbXBsZSBub25jZQ==258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            )),
            "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
        );
    }

    #[test]
    fn base64_encodes_partial_chunks() {
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }

    #[test]
    fn auth_state_requires_all_identity_fields() {
        let valid = json!({
            "type": "auth_state",
            "logged_in": false,
            "is_active": false,
            "device_name": "Cassette"
        });
        assert!(validate_auth_state(&valid).is_ok());
        assert!(validate_auth_state(&json!({ "type": "playback_state" })).is_err());
    }

    #[test]
    fn auth_events_mark_the_discovered_endpoint_as_validated() {
        let mut state = snapshot("connecting", None);
        let event = json!({
            "type": "auth_state",
            "logged_in": true,
            "is_active": true,
            "device_name": "Cassette"
        });

        assert!(apply_event(&mut state, &event));
        assert_eq!(state["endpointValidated"], true);
        assert_eq!(state["connection"], "ready");
        assert_eq!(state["activeDevice"]["isLocal"], true);
    }

    #[test]
    fn playback_state_events_translate_into_the_app_snapshot() {
        let mut state = snapshot("ready", None);
        state["endpointValidated"] = json!(true);
        let event = json!({
            "type": "playback_state",
            "status": "playing",
            "position": { "position_ms": 45_000, "timestamp_ms": 123_456, "speed": 1.25 },
            "volume": 64,
            "is_active": true,
            "item": {
                "uri": "spotify:track:1",
                "decorations": {
                    "identity": { "name": "Window Seat" },
                    "playback": { "duration_ms": 180_000 },
                    "parent": {
                        "entity": {
                            "uri": "spotify:album:1",
                            "decorations": { "identity": { "name": "Night Buses" } }
                        }
                    },
                    "visual_identity": {
                        "cover": [{ "size": "large", "url": "https://example.com/cover.jpg" }]
                    }
                },
                "creators": [{
                    "entity": { "decorations": { "identity": { "name": "The Paper Lanterns" } } }
                }]
            },
            "options": { "shuffle": true, "repeat": "context" }
        });

        assert!(apply_event(&mut state, &event));
        assert_eq!(state["playing"], true);
        assert_eq!(state["positionMs"], 45_000);
        assert_eq!(state["positionTimestampMs"], 123_456);
        assert_eq!(state["positionSpeed"], 1.25);
        assert_eq!(state["durationMs"], 180_000);
        assert_eq!(state["volume"], 0.64);
        assert_eq!(state["shuffle"], true);
        assert_eq!(state["repeat"], "all");
        assert_eq!(state["activeDevice"]["name"], "Cassette");
        assert_eq!(state["track"]["id"], "spotify:track:1");
        assert_eq!(state["track"]["title"], "Window Seat");
        assert_eq!(state["track"]["artist"], "The Paper Lanterns");
        assert_eq!(state["track"]["album"], "Night Buses");
        assert_eq!(state["track"]["albumId"], "spotify:album:1");
        assert_eq!(
            state["track"]["artworkUrl"],
            "https://example.com/cover.jpg"
        );
    }

    #[test]
    fn incremental_soloist_events_update_transport_and_options() {
        let mut state = snapshot("ready", None);
        state["positionMs"] = json!(21_000);
        state["positionTimestampMs"] = json!(7);
        state["positionSpeed"] = json!(1.0);
        let track = json!({
            "uri": "spotify:track:2",
            "decorations": {
                "identity": { "name": "Second track" },
                "playback": { "duration_ms": 90_000 }
            }
        });

        assert!(apply_event(
            &mut state,
            &json!({ "type": "track_changed", "item": track })
        ));
        assert_eq!(state["track"]["title"], "Second track");
        assert_eq!(state["positionMs"], 0);
        assert_eq!(state["positionTimestampMs"], Value::Null);
        assert_eq!(state["positionSpeed"], 1.0);
        assert_eq!(state["durationMs"], 90_000);

        assert!(apply_event(
            &mut state,
            &json!({ "type": "playback_changed", "status": "paused" })
        ));
        assert_eq!(state["playing"], false);

        assert!(apply_event(
            &mut state,
            &json!({
                "type": "position_sync",
                "position": { "position_ms": 12_500, "timestamp_ms": 10, "speed": 0.0 }
            })
        ));
        assert_eq!(state["positionMs"], 12_500);
        assert_eq!(state["positionTimestampMs"], 10);
        assert_eq!(state["positionSpeed"], 0.0);

        assert!(apply_event(
            &mut state,
            &json!({ "type": "volume_changed", "volume": 37 })
        ));
        assert_eq!(state["volume"], 0.37);

        assert!(apply_event(
            &mut state,
            &json!({ "type": "options_changed", "options": { "shuffle": false, "repeat": "track" } })
        ));
        assert_eq!(state["shuffle"], false);
        assert_eq!(state["repeat"], "one");
    }

    #[test]
    fn track_fields_from_the_entity_pass_through_and_survive_thinner_events() {
        let mut state = snapshot("ready", None);
        let described = json!({
            "type": "playback_state",
            "status": "playing",
            "position": { "position_ms": 1_000, "timestamp_ms": 1, "speed": 1.0 },
            "volume": 50,
            "is_active": true,
            "item": {
                "uri": "spotify:track:1",
                "external_ids": { "isrc": "GBAYE0000001" },
                "external_urls": { "spotify": "https://open.spotify.com/track/1" },
                "disc_number": 2,
                "popularity": 55,
                "decorations": {
                    "identity": { "name": "Window Seat" },
                    "playback": { "duration_ms": 180_000 }
                }
            },
            "options": { "shuffle": false, "repeat": "off" }
        });
        assert!(apply_event(&mut state, &described));
        assert_eq!(state["track"]["isrc"], "GBAYE0000001");
        assert_eq!(state["track"]["discNumber"], 2);
        assert_eq!(state["track"]["popularity"], 55);
        assert_eq!(
            state["track"]["spotifyUrl"],
            "https://open.spotify.com/track/1"
        );

        // The next event describes the same recording without any of them; the
        // fields already known are carried over, not dropped.
        let thin = json!({
            "type": "playback_state",
            "status": "paused",
            "position": { "position_ms": 2_000, "timestamp_ms": 2, "speed": 1.0 },
            "volume": 50,
            "is_active": true,
            "item": {
                "uri": "spotify:track:1",
                "decorations": {
                    "identity": { "name": "Window Seat" },
                    "playback": { "duration_ms": 180_000 }
                }
            },
            "options": { "shuffle": false, "repeat": "off" }
        });
        assert!(apply_event(&mut state, &thin));
        assert_eq!(state["track"]["isrc"], "GBAYE0000001");
        assert_eq!(state["track"]["discNumber"], 2);
        assert_eq!(
            state["track"]["spotifyUrl"],
            "https://open.spotify.com/track/1"
        );

        // A different recording borrows nothing.
        let other = json!({
            "type": "track_changed",
            "item": {
                "uri": "spotify:track:2",
                "decorations": {
                    "identity": { "name": "Second track" },
                    "playback": { "duration_ms": 90_000 }
                }
            }
        });
        assert!(apply_event(&mut state, &other));
        assert_eq!(state["track"]["id"], "spotify:track:2");
        assert_eq!(state["track"]["isrc"], Value::Null);
        assert_eq!(state["track"]["discNumber"], Value::Null);
    }
}
