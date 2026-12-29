//! Cassette's native layer.
//!
//! Deliberately small. The interface, the Spotify Web API and the Web Playback
//! SDK all live in the WebView; Rust only does the things a WebView cannot do
//! safely or at all:
//!
//! * store the Spotify refresh token through Windows DPAPI (`secure`),
//! * run the loopback HTTP listener that receives Spotify's OAuth redirect,
//! * open the system browser for sign-in,
//! * resolve album spines through MusicBrainz and the Cover Art Archive with a
//!   rate-limited native request,
//! * answer the DRM probe the release workflow runs on a Windows runner.
//!
//! Every command takes primitives and returns primitives, so the IPC surface
//! stays narrow and there is no serialisable model to keep in sync with TypeScript.

mod discord;
mod local;
mod lyrics;
mod secure;
mod soloist;
mod soloist_fetch;
mod soloist_runtime;
mod spines;
mod taskbar;
mod tray;

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use tauri::Emitter;

/// How long the loopback listener waits for Spotify before giving up.
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);

/// The path Spotify sends the user back to. It must match the path of the
/// redirect URI the user registers, because Spotify accepts any loopback port
/// for a PKCE request but requires the path to match.
const CALLBACK_PATH: &str = "/callback";

#[derive(Default)]
struct Loopback {
    cancel: Mutex<Option<Arc<AtomicBool>>>,
}

// ---------------------------------------------------------------------------
// Credential storage
// ---------------------------------------------------------------------------

#[tauri::command]
fn secure_get(app: tauri::AppHandle) -> Result<Option<String>, String> {
    secure::read(&app)
}

#[tauri::command]
fn secure_set(app: tauri::AppHandle, value: String) -> Result<(), String> {
    if value.is_empty() {
        return Err("Refusing to store an empty credential.".to_string());
    }
    secure::write(&app, &value)
}

#[tauri::command]
fn secure_clear(app: tauri::AppHandle) -> Result<(), String> {
    secure::clear(&app)
}

/// Save the user's Soloist API key in native credential storage.
/// The secret is never returned to the WebView.
///
/// The key is stored for the dormant Soloist path only. Saving it no longer
/// starts an engine and no longer waits for one: playback runs on Spotify's own
/// player, so a key cannot decide whether the app plays.
#[tauri::command]
async fn soloist_key_set(app: tauri::AppHandle, value: String) -> Result<(), String> {
    secure::soloist_key_write(&app, &value)?;
    Ok(())
}

/// Wait for the engine to say whether it is playing, and report that.
fn wait_for_engine(app: &tauri::AppHandle, limit: std::time::Duration) -> Result<(), String> {
    use tauri::Manager;

    let supervisor = app.state::<soloist_runtime::Supervisor>();
    let deadline = std::time::Instant::now() + limit;
    loop {
        let snapshot = supervisor.get_snapshot().unwrap_or_default();
        match snapshot["connection"].as_str() {
            Some("ready") => return Ok(()),
            Some("error") => {
                return Err(snapshot["message"]
                    .as_str()
                    .unwrap_or("Soloist could not start with this key.")
                    .to_string())
            }
            // The engine is up and Spotify has not accepted the key. That is a
            // failure to report, not a player to keep.
            Some("signed-out") => {
                return Err(
                    "Soloist is running, but Spotify has not accepted the key. Save the key again, or use the key you set up yourself."
                        .to_string(),
                )
            }
            _ => {}
        }
        if std::time::Instant::now() >= deadline {
            return Err(
                "Soloist is running, but Spotify has not accepted the key yet. Save the key again, or use the key you set up yourself."
                    .to_string(),
            );
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    }
}

/// Everything Settings needs to show the manual path when provisioning fails:
/// the command with the real paths filled in, where the key lands, and whether
/// the manual mode is already on.
#[tauri::command]
fn soloist_manual_key_info(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    use tauri::Manager;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Cassette could not locate its app data folder: {error}"))?;
    let data_dir = soloist_fetch::install_dir(&app_data_dir).join("data");
    let executable = soloist_fetch::install_dir(&app_data_dir).join("soloist.exe");
    let command = format!(
        "\"{}\" setup-api-key --data-dir \"{}\"",
        executable.display(),
        data_dir.display()
    );
    Ok(serde_json::json!({
        "command": command,
        "dataDir": data_dir.display().to_string(),
        "executable": executable.display().to_string(),
        "manual": soloist_fetch::manual_key(&app_data_dir),
    }))
}

/// Use the key that is already in Soloist's data folder instead of
/// provisioning again, and stop the engine so nothing keeps running on the key
/// it had before.
#[tauri::command]
fn soloist_use_existing_key(
    app: tauri::AppHandle,
    supervisor: tauri::State<'_, soloist_runtime::Supervisor>,
    manual: bool,
) -> Result<(), String> {
    use tauri::Manager;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Cassette could not locate its app data folder: {error}"))?;
    soloist_fetch::set_manual_key(&app_data_dir, manual)?;
    supervisor.shutdown();
    Ok(())
}

#[tauri::command]
fn soloist_key_clear(
    app: tauri::AppHandle,
    supervisor: tauri::State<'_, soloist_runtime::Supervisor>,
) -> Result<(), String> {
    use tauri::Manager;

    supervisor.shutdown();
    secure::soloist_key_clear(&app)?;
    // Soloist keeps its own copy in its data folder, so removing ours alone
    // would leave a working credential behind. The folder is Soloist's device
    // identity as well as its key, and the person asked for the key to be gone,
    // so it goes with it.
    if let Ok(app_data_dir) = app.path().app_data_dir() {
        let data_dir = soloist_fetch::install_dir(&app_data_dir).join("data");
        let _ = std::fs::remove_dir_all(&data_dir);
    }
    supervisor.set_error_state(&app, "Soloist key not configured");
    Ok(())
}

#[tauri::command]
fn soloist_get_state(
    supervisor: tauri::State<'_, soloist_runtime::Supervisor>,
) -> Result<serde_json::Value, String> {
    supervisor.get_snapshot()
}

#[tauri::command]

fn soloist_is_configured(app: tauri::AppHandle) -> Result<bool, String> {
    Ok(secure::soloist_key_read(&app)?.is_some())
}

/// Whether music is playing, kept where the window's close handler can read it. The page reports
/// it from the snapshot, so the close handler never has to ask the page and wait for an answer.
#[derive(Default)]
struct NowPlaying(AtomicBool);

/// The stored choice about closing the window, for the Settings screen to render.
#[tauri::command]
fn window_behaviour_get(app: tauri::AppHandle) -> serde_json::Value {
    let behaviour = tray::read(&app);
    // Built here rather than derived: `serde` with the derive feature is not a dependency of this
    // crate, and one struct's shape is not worth adding it. serde_json already is one.
    serde_json::json!({
        "keepInTray": behaviour.keep_in_tray,
        "noticeSeen": behaviour.notice_seen,
    })
}

/// Store the choice and put the tray in step with it, without a restart.
#[tauri::command]
fn window_behaviour_set(
    app: tauri::AppHandle,
    keep_in_tray: bool,
    notice_seen: bool,
) -> Result<(), String> {
    tray::write(
        &app,
        tray::Behaviour {
            keep_in_tray,
            notice_seen,
        },
    )?;
    tray::apply(&app)
}

/// The page says whether something is playing, so a close while silent is quiet.
#[tauri::command]
fn playback_playing_set(playing: bool, state: tauri::State<'_, NowPlaying>) {
    state.0.store(playing, Ordering::Relaxed);
}

/// Draw the taskbar thumbnail's transport row, or take it away.
///
/// Windows draws the row itself, on the thread that owns the window, so the work is handed there
/// and its answer comes back: a command that quietly did nothing would leave the page believing
/// the row is on screen. The page sends `{ visible, playing, tooltip }` and nothing else.
#[tauri::command]
fn taskbar_set(app: tauri::AppHandle, row: serde_json::Value) -> Result<(), String> {
    let row = taskbar::Row::from_json(&row);
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = sender.send(taskbar::apply(&row));
    })
    .map_err(|error| format!("Cassette could not reach its window: {error}"))?;
    match receiver.recv_timeout(std::time::Duration::from_secs(2)) {
        Ok(result) => result,
        // The window went before the row could be drawn, so there is nothing left to draw on.
        Err(_) => Ok(()),
    }
}

/// Fetch Spotify's current Soloist build when the machine has none.
///
/// The download is blocking work, so it runs off the runtime's own threads:
/// building a blocking client inside them would panic.
#[tauri::command]
async fn soloist_install(app: tauri::AppHandle, force: Option<bool>) -> Result<String, String> {
    use tauri::Manager;

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Cassette could not locate its app data folder: {error}"))?;
    let directory = app_data_dir.clone();
    let replace = force.unwrap_or(false);
    // Recorded before the attempt: a failed download must not leave an earlier
    // refusal in place.
    soloist_fetch::clear_choice(&app_data_dir);
    let installed = tauri::async_runtime::spawn_blocking(move || {
        soloist_fetch::ensure_installed(&directory, replace)
    })
    .await
    .map_err(|error| format!("Cassette could not finish the Soloist download: {error}"))?;
    let path = installed?;
    Ok(path.display().to_string())
}

/// Report the installed Soloist build Cassette last recorded, or null.
#[tauri::command]
fn soloist_build_info(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    soloist::read_recorded_build(&app)
}

#[tauri::command]
async fn soloist_start(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;

    if secure::soloist_key_read(&app)?.is_none() {
        return Err("Soloist key not configured".to_string());
    }
    // With no Spotify token of its own the app is signed out, and the engine
    // will be too. That is not a bad key, so it is not reported as one.
    let signed_in = secure::read(&app)?.is_some();
    app.state::<soloist_runtime::Supervisor>()
        .start(app.clone());
    // Start answers with what the engine actually did. An engine that is up but
    // that Spotify will not accept is a failure the interface can fall back
    // from, instead of a player that looks fine and never plays.
    let handle = app.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        wait_for_engine(&handle, std::time::Duration::from_secs(25))
    })
    .await
    .map_err(|error| format!("Cassette could not wait for Soloist: {error}"))?;
    match outcome {
        // Signed out of Spotify itself is a different problem from a key
        // Spotify will not take, and the interface already says which.
        Err(error) if !signed_in && error.contains("has not accepted the key") => Ok(()),
        other => other,
    }
}

#[tauri::command]
fn soloist_stop(app: tauri::AppHandle, supervisor: tauri::State<'_, soloist_runtime::Supervisor>) {
    supervisor.shutdown();
    supervisor.set_stopped_state(&app);
}

/// Send one validated Soloist WebSocket operation through the native connection.
#[tauri::command]
fn soloist_send(
    app: tauri::AppHandle,
    supervisor: tauri::State<'_, soloist_runtime::Supervisor>,
    operation: serde_json::Value,
) -> Result<(), String> {
    supervisor.send(&app, operation)
}

/// A chosen executable has to answer as a real Spotify Soloist build before
/// Cassette will save it, so a bad path fails here instead of at playback.
pub fn verify_executable_choice(path: &std::path::Path) -> Result<(), String> {
    if !path.exists() {
        return Err(format!("There is no file at {}.", path.display()));
    }
    if !path.is_file() {
        return Err(format!("{} is not a file.", path.display()));
    }
    #[cfg(windows)]
    {
        let is_exe = path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"));
        if !is_exe {
            return Err(format!(
                "{} is not a Windows executable. Choose soloist.exe.",
                path.display()
            ));
        }
    }
    let build = soloist::read_build_info(path)?;
    // Refuse only what cannot be an engine at all. A build whose date cannot be
    // read is an engine of unknown age, not an invalid file: the runtime's own
    // exit code 10 reports a real expiry, which beats our guess at a string.
    if build.raw.trim().is_empty() && build.exit_code != Some(0) {
        return Err(format!(
            "{} exited with code {:?} and printed nothing at all, so Cassette cannot use it.",
            path.display(),
            build.exit_code
        ));
    }
    if build.build_date.is_none() {
        eprintln!(
            "Cassette accepted {} without a readable build date, so its expiry is unknown. {}",
            path.display(),
            soloist::describe_output(&build)
        );
    }
    Ok(())
}

#[tauri::command]
async fn soloist_executable_path_set(
    app: tauri::AppHandle,
    supervisor: tauri::State<'_, soloist_runtime::Supervisor>,
    path: Option<String>,
) -> Result<(), String> {
    let chosen = path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    if let Some(chosen) = chosen.as_deref() {
        let candidate = std::path::PathBuf::from(chosen);
        // Checking the chosen file runs it, which is blocking work: off the
        // runtime's threads, so the window cannot freeze while it happens.
        tauri::async_runtime::spawn_blocking(move || verify_executable_choice(&candidate))
            .await
            .map_err(|error| format!("Cassette could not check that file: {error}"))??;
    }
    soloist::save_configured_executable_path(&app, chosen.as_deref())?;
    supervisor.shutdown();
    Ok(())
}

#[tauri::command]
fn soloist_resolve_executable(
    app: tauri::AppHandle,
    configured_path: Option<String>,
) -> Result<String, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cassette could not locate its app data folder: {e}"))?;
    let configured = match configured_path.filter(|path| !path.trim().is_empty()) {
        Some(path) => Some(std::path::PathBuf::from(path)),
        None => soloist::read_configured_executable_path(&app)?,
    };
    soloist::resolve_executable(configured.as_deref(), &app_data_dir)
        .map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn fetch_lyrics_provider(
    provider: String,
    title: String,
    artist: String,
    primary_artist: Option<String>,
    album: String,
    duration_ms: f64,
    isrc: Option<String>,
) -> Result<Option<serde_json::Value>, String> {
    if !duration_ms.is_finite()
        || duration_ms <= 0.0
        || title.trim().is_empty()
        || artist.trim().is_empty()
    {
        return Ok(None);
    }
    lyrics::fetch(
        &provider,
        lyrics::TrackQuery {
            title: &title,
            artist: &artist,
            primary_artist: primary_artist.as_deref(),
            album: &album,
            duration_seconds: duration_ms / 1000.0,
            isrc: isrc.as_deref(),
        },
    )
    .await
}

#[tauri::command]
async fn find_cover_art_spine(
    title: String,
    artist: String,
) -> Result<Vec<serde_json::Value>, serde_json::Value> {
    spines::lookup(&title, &artist)
        .await
        .map(|found| found.iter().map(spines::Candidate::to_json).collect())
        .map_err(|error| error.to_json())
}

// ---------------------------------------------------------------------------
// Opening the system browser
// ---------------------------------------------------------------------------

/// Only these destinations may be opened. The frontend cannot ask the OS to open
/// anything else, which keeps this command from becoming a general-purpose
/// launcher.
const ALLOWED_PREFIXES: [&str; 5] = [
    "https://accounts.spotify.com/authorize",
    "https://developer.spotify.com/dashboard",
    "https://www.spotify.com/account/overview",
    "https://open.spotify.com/",
    // The app's own release page, which the version pill opens. It is this repository and no
    // wider: the command stays a way to open a known page, not a way to open the web.
    "https://github.com/eyadmkv/cassette/releases",
];

fn url_is_allowed(url: &str) -> bool {
    if url.contains(['"', '\'', '\\', '\n', '\r', ' ', '\0']) {
        return false;
    }
    ALLOWED_PREFIXES
        .iter()
        .any(|prefix| url.starts_with(prefix))
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !url_is_allowed(&url) {
        return Err("Cassette will not open that address.".to_string());
    }
    open_in_browser(&url)
}

#[cfg(windows)]
fn open_in_browser(url: &str) -> Result<(), String> {
    use std::ffi::c_void;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show: i32,
        ) -> *mut c_void;
    }

    let wide: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: both strings are null-terminated and outlive the call.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    if result as isize <= 32 {
        return Err(
            "Cassette could not open your browser. Open the sign-in link manually.".to_string(),
        );
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_in_browser(url: &str) -> Result<(), String> {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Cassette could not open your browser: {e}"))
}

// ---------------------------------------------------------------------------
// OAuth loopback listener
// ---------------------------------------------------------------------------

fn first_line(request: &str) -> Option<&str> {
    request.lines().next()
}

/// Pull the query string out of `GET /callback?code=...&state=... HTTP/1.1`.
fn query_of(request_line: &str) -> Option<String> {
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?;
    let target = parts.next()?;
    if method != "GET" {
        return None;
    }
    let (path, query) = target.split_once('?')?;
    if path != CALLBACK_PATH {
        return None;
    }

    // A callback without a state or without either a code or an OAuth error is
    // not a completed authorization response. Keep the listener alive so a stray
    // browser request cannot consume the one-use callback.
    let has_state = query.split('&').any(|part| {
        part.split_once('=')
            .is_some_and(|(key, value)| key == "state" && !value.is_empty())
    });
    let has_response = query.split('&').any(|part| {
        part.split_once('=')
            .is_some_and(|(key, _)| key == "code" || key == "error")
    });
    if !has_state || !has_response {
        return None;
    }
    Some(query.to_string())
}

fn respond(stream: &mut TcpStream, title: &str, message: &str) {
    let body = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">\
         <title>{title}</title><style>\
         body{{margin:0;min-height:100vh;display:grid;place-items:center;\
         font-family:'Segoe UI',system-ui,sans-serif;background:#c5c9cc;color:#15171a}}\
         main{{max-width:30rem;padding:2rem;border-radius:12px;background:#e9ebec;\
         border:1px solid #9aa0a6;box-shadow:0 3px 0 #9aa0a6}}\
         h1{{font-size:1.35rem;margin:0 0 .5rem}}p{{margin:0;line-height:1.6;color:#3d434a}}\
         </style></head><body><main><h1>{title}</h1><p>{message}</p></main></body></html>"
    );
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn serve(listener: TcpListener, cancel: Arc<AtomicBool>, app: tauri::AppHandle) {
    let deadline = Instant::now() + CALLBACK_TIMEOUT;
    let _ = listener.set_nonblocking(true);

    while Instant::now() < deadline {
        if cancel.load(Ordering::SeqCst) {
            return;
        }
        match listener.accept() {
            Ok((mut stream, _addr)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buffer = [0u8; 8192];
                let read = match stream.read(&mut buffer) {
                    Ok(n) => n,

                    Err(_) => continue,
                };
                let request = String::from_utf8_lossy(&buffer[..read]).to_string();
                let line = match first_line(&request) {
                    Some(line) => line.to_string(),
                    None => continue,
                };
                // Ignore stray requests such as /favicon.ico and keep waiting.
                let query = match query_of(&line) {
                    Some(query) => query,
                    None => {
                        respond(
                            &mut stream,
                            "Cassette",
                            "Waiting for Spotify to send you back.",
                        );
                        continue;
                    }
                };
                if query.contains("error=") {
                    respond(
                        &mut stream,
                        "Sign-in was not completed",
                        "Spotify reported that permission was not granted. You can close this tab and try again in Cassette.",
                    );
                } else {
                    respond(
                        &mut stream,
                        "You are signed in",
                        "Close this tab and return to Cassette.",
                    );
                }

                let _ = app.emit("oauth://callback", query);
                return;
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(_) => {
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    }
    let _ = app.emit(
        "oauth://error",
        "Spotify did not send you back in time. Try connecting again.",
    );
}

/// Binds the loopback listener and returns the port actually in use.
///
/// Spotify accepts any port on a loopback address for a PKCE request as long as
/// the path matches the registered redirect URI, so falling back to a free port
/// is safe and avoids "port already in use" failures.
#[tauri::command]
fn oauth_start(
    state: tauri::State<'_, Loopback>,
    app: tauri::AppHandle,
    port_hint: u16,
) -> Result<u16, String> {
    let listener = TcpListener::bind(("127.0.0.1", port_hint))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .map_err(|e| format!("Cassette could not open a local port for sign-in: {e}"))?;

    // Each listener owns its own cancellation flag. Re-starting sign-in must not
    // reset a flag while an older listener is still polling it.
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut active = state
            .cancel
            .lock()
            .map_err(|_| "Cassette could not manage the sign-in listener.".to_string())?;
        if let Some(previous) = active.as_ref() {
            previous.store(true, Ordering::SeqCst);
        }
        *active = Some(Arc::clone(&cancel));
    }
    let port = listener
        .local_addr()
        .map_err(|e| format!("Cassette could not read the local port: {e}"))?
        .port();

    std::thread::spawn(move || serve(listener, cancel, app));
    Ok(port)
}

#[tauri::command]
fn oauth_cancel(state: tauri::State<'_, Loopback>) {
    if let Ok(active) = state.cancel.lock() {
        if let Some(cancel) = active.as_ref() {
            cancel.store(true, Ordering::SeqCst);
        }
    }
}

// ---------------------------------------------------------------------------

// DRM probe (release workflow only)
// ---------------------------------------------------------------------------

/// The release workflow sets CASSETTE_EME_PROBE to a file path. When it is set,
/// the interface reports what the WebView2 runtime can decrypt and the app exits,
/// so the runner can answer "can this shell play Spotify audio at all?" without
/// a Spotify account.
#[tauri::command]
fn probe_target() -> Option<String> {
    std::env::var("CASSETTE_EME_PROBE")
        .ok()
        .filter(|path| !path.is_empty())
}

/// Carry what is playing to Discord, or clear it with a null activity.
///
/// This never runs on the playback path: a missing Discord, a closed socket or
/// a failed write changes nothing about the audio.
#[tauri::command]
fn discord_presence_set(
    presence: tauri::State<'_, discord::Presence>,
    activity: Option<serde_json::Value>,
) {
    presence.set(activity);
}

#[tauri::command]
fn probe_result(app: tauri::AppHandle, payload: String) -> Result<(), String> {
    let path =
        std::env::var("CASSETTE_EME_PROBE").map_err(|_| "No probe target is set.".to_string())?;
    std::fs::write(&path, payload).map_err(|e| format!("Could not write the probe result: {e}"))?;
    app.exit(0);
    Ok(())
}

// ---------------------------------------------------------------------------

/// Cassette's app-data folder name, which is the bundle identifier from
/// tauri.conf.json. Headless runs need it before the interface has started.
const APP_DATA_FOLDER: &str = "com.eyadmkv.cassette";

/// Fetch Soloist without starting the interface, for the proof job. The
/// installer no longer asks: Soloist is dormant and nothing offers it.
/// Returns a process exit code: zero when Soloist is ready to run.
pub fn install_soloist_headless() -> i32 {
    let directory = match app_data_directory() {
        Some(directory) => directory,
        None => return 1,
    };
    // Record the yes before the attempt: a download that fails here is retried
    // on the next start without asking again. A failure to record it is no
    // reason to skip a download the person just agreed to.
    let _ = soloist_fetch::record_choice(&directory, true);
    match soloist_fetch::ensure_installed(&directory, false) {
        Ok(_) => 0,
        Err(error) => {
            // Nobody is watching a headless run, so leave a trail.
            eprintln!("Cassette could not download Spotify Soloist: {error}");
            1
        }
    }
}

/// Provision the engine with a key, without a window or an event loop.
///
/// The proof job cannot click Settings, and building a Tauri app just to reach
/// one command hung the runner for twenty minutes, so this does the part that
/// matters: the engine is given the key and records that it was.
pub fn run_key_change_probe() -> i32 {
    let Some(directory) = app_data_directory() else {
        return 1;
    };
    let key = std::env::var("CASSETTE_KEY_PROBE").unwrap_or_default();
    if key.is_empty() {
        return 1;
    }
    let executable = soloist_fetch::install_dir(&directory).join("soloist.exe");
    if !executable.is_file() {
        return 1;
    }
    let marker = directory.join("soloist").join("key-provisioned.txt");
    let _ = std::fs::remove_file(&marker);
    match soloist_runtime::provision_key_for_probe(&directory, &executable, &key) {
        Ok(()) if marker.is_file() => 0,
        Ok(()) => 2,
        Err(_) => 3,
    }
}

/// Take the one lock that says this is the only copy of Cassette running.
///
/// Two copies share `engine.pid`, the engine's data folder and its socket
/// files, so the second one ends the first one's engine and then fights it for
/// a folder that is already locked. The lock is a file lock, so the system
/// drops it when the process ends, however it ends: a crashed copy cannot keep
/// the app from starting again.
fn claim_single_instance(app_data_dir: &std::path::Path) -> Option<std::fs::File> {
    std::fs::create_dir_all(app_data_dir).ok()?;
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(app_data_dir.join("cassette.lock"))
        .ok()?;
    // A copy that is closing takes a moment to let go, and the app is started
    // again right after an update, so give it that moment before deciding
    // somebody else is using it.
    for attempt in 0..10 {
        if file.try_lock().is_ok() {
            return Some(file);
        }
        if attempt < 9 {
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
    }
    None
}

/// Tell the person why nothing opened when a copy is already running.
///
/// `CASSETTE_NO_DIALOG` is set by the Windows proof job, which has nobody to
/// click the box and needs the second copy to end on its own.
#[cfg(windows)]
fn say_already_running() {
    use std::os::windows::ffi::OsStrExt;

    const MB_OK: u32 = 0x0000_0000;
    const MB_ICONINFORMATION: u32 = 0x0000_0040;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            window: *mut core::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            kind: u32,
        ) -> i32;
    }

    if std::env::var_os("CASSETTE_NO_DIALOG").is_some() {
        eprintln!("Cassette is already running.");
        return;
    }
    let text: Vec<u16> =
        std::ffi::OsStr::new("Cassette is already running. Use the window that is already open.")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
    let caption: Vec<u16> = std::ffi::OsStr::new("Cassette")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: both strings are null terminated and outlive the call.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            caption.as_ptr(),
            MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND,
        );
    }
}

#[cfg(not(windows))]
fn say_already_running() {
    eprintln!("Cassette is already running.");
}

/// Say whether this process could take the single-instance lock, without a
/// window. The proof job reads the exit code: 0 took the lock and let it go,
/// 40 another copy holds it, 1 the app-data folder is unknown.
pub fn run_single_instance_probe() -> i32 {
    let Some(directory) = app_data_directory() else {
        return 1;
    };
    match claim_single_instance(&directory) {
        // Let it go at once: this run only wanted to know whether it could.
        Some(file) => {
            let _ = file.unlock();
            0
        }
        None => 40,
    }
}

/// Record a declined download, for the dormant Soloist path. The app then leaves the
/// engine on the SDK and offers the download in Settings instead.
pub fn decline_soloist_headless() -> i32 {
    match app_data_directory() {
        Some(directory) => match soloist_fetch::record_choice(&directory, false) {
            Ok(()) => 0,
            Err(_) => 1,
        },
        None => 1,
    }
}

fn app_data_directory() -> Option<PathBuf> {
    if cfg!(windows) {
        let base = std::env::var_os("APPDATA")?;
        return Some(PathBuf::from(base).join(APP_DATA_FOLDER));
    }
    if let Some(base) = std::env::var_os("XDG_DATA_HOME") {
        return Some(PathBuf::from(base).join(APP_DATA_FOLDER));
    }
    let home = std::env::var_os("HOME")?;
    let share = PathBuf::from(home).join(".local").join("share");
    Some(share.join(APP_DATA_FOLDER))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // One copy at a time, before anything reads or writes the engine's folder.
    let _instance = match app_data_directory() {
        Some(directory) => match claim_single_instance(&directory) {
            Some(file) => Some(file),
            None => {
                say_already_running();
                return;
            }
        },
        // Without a known app-data folder there is nothing to lock against, and
        // refusing to start would be worse than starting.
        None => None,
    };
    let builder = tauri::Builder::default()
        .manage(Loopback::default())
        .manage(soloist_runtime::Supervisor::default())
        .manage(discord::Presence::default())
        .setup(|app| {
            // Soloist is dormant: playback runs on Spotify's own player, which
            // the interface starts. Nothing starts a second Spotify device at
            // launch any more, because with a key saved it came up as a device
            // called Cassette that play could be routed to.
            //
            // An engine an earlier build left running still holds the data
            // folder and the device name, so the record is read and cleared and
            // that process is ended if it is provably ours. Nothing is started.
            if let Ok(app_data_dir) = app.path().app_data_dir() {
                soloist_runtime::end_previous_engine(&app_data_dir);
            }

            // A folder chosen in an earlier run has to be readable through the asset protocol
            // again: the scope is not remembered on disk, and without this the shelf comes up full
            // of tapes whose files the player cannot open.
            let _ = local::allow_stored_folder(app.handle());

            // A person who chose to keep playing in the tray gets the icon at launch; everyone
            // else never sees one.
            let _ = tray::apply(app.handle());

            // The taskbar's thumbnail row needs the window's handle and one icon set, both of
            // which exist now. A machine where the shell will not take a row still plays music,
            // so this is reported and not fatal.
            if let Err(error) = taskbar::install(app.handle()) {
                eprintln!("Cassette will not show a taskbar row: {error}");
            }
            Ok(())
        })
        .manage(NowPlaying::default())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init());

    // The updater exists only on desktop, and its key is the one thing that must never
    // be lost: an app that cannot verify a signature can never be updated again.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    let app = builder
        .invoke_handler(tauri::generate_handler![
            secure_get,
            secure_set,
            secure_clear,
            soloist_key_set,
            soloist_key_clear,
            soloist_manual_key_info,
            soloist_use_existing_key,
            soloist_get_state,
            soloist_is_configured,
            soloist_start,
            soloist_stop,
            soloist_send,
            soloist_executable_path_set,
            soloist_resolve_executable,
            fetch_lyrics_provider,
            soloist_build_info,
            soloist_install,
            discord_presence_set,
            find_cover_art_spine,
            open_external,
            oauth_start,
            oauth_cancel,
            probe_target,
            probe_result,
            window_behaviour_get,
            window_behaviour_set,
            playback_playing_set,
            taskbar_set,
            local::local_pick_folder,
            local::local_scan,
            local::local_albums,
            local::local_tracks,
            local::local_artwork,
            local::local_forget,
            local::local_lyrics,
            local::local_status,
        ])
        .on_window_event(|window, event| {
            // The tray window is a popup: it goes when it loses focus, the way every other tray
            // popup does, and closing it is never the same as closing the app.
            if window.label() == tray::MINI_WINDOW {
                match event {
                    tauri::WindowEvent::Focused(false) => {
                        let _ = window.hide();
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    _ => {}
                }
                return;
            }
            let tauri::WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            let app = window.app_handle();
            let playing = app.state::<NowPlaying>().0.load(Ordering::Relaxed);
            match tray::close_action(tray::read(app), playing) {
                tray::CloseAction::Hide => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                tray::CloseAction::Quit => {}
                tray::CloseAction::Ask => {
                    // The notice is shown once, on the first close while something is playing.
                    api.prevent_close();
                    let handle = app.clone();
                    window
                        .dialog()
                        .message(
                            "Closing the window stops the music. You can keep it playing in the tray \
                             instead, and change that any time in Settings.",
                        )
                        .title("Cassette will stop playing")
                        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancelCustom(
                            "Keep playing in the tray".to_string(),
                            "Quit Cassette".to_string(),
                        ))
                        .show(move |keep_in_tray| {
                            let _ = tray::write(
                                &handle,
                                tray::Behaviour {
                                    keep_in_tray,
                                    notice_seen: true,
                                },
                            );
                            let _ = tray::apply(&handle);
                            if keep_in_tray {
                                if let Some(window) = handle.get_webview_window("main") {
                                    let _ = window.hide();
                                }
                            } else {
                                handle.exit(0);
                            }
                        });
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building Cassette");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            // Leave nothing behind in someone's profile.
            app_handle.state::<discord::Presence>().stop();
            app_handle.state::<soloist_runtime::Supervisor>().shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_callback_query() {
        let line = "GET /callback?code=abc123&state=xyz HTTP/1.1";
        assert_eq!(query_of(line).as_deref(), Some("code=abc123&state=xyz"));
    }

    #[test]
    fn ignores_other_paths_and_methods() {
        assert_eq!(query_of("GET /favicon.ico HTTP/1.1"), None);
        assert_eq!(query_of("POST /callback?code=1 HTTP/1.1"), None);
        assert_eq!(query_of("garbage"), None);
    }

    #[test]
    fn ignores_a_callback_without_a_query_or_state() {
        assert_eq!(query_of("GET /callback HTTP/1.1"), None);
        assert_eq!(query_of("GET /callback?code=abc HTTP/1.1"), None);
        assert_eq!(query_of("GET /callback?error=access_denied HTTP/1.1"), None);
        assert_eq!(query_of("GET /callback?state=xyz HTTP/1.1"), None);
    }

    #[test]
    fn accepts_code_and_denial_callbacks_only_with_state() {
        assert_eq!(
            query_of("GET /callback?code=abc&state=xyz HTTP/1.1").as_deref(),
            Some("code=abc&state=xyz")
        );
        assert_eq!(
            query_of("GET /callback?error=access_denied&state=xyz HTTP/1.1").as_deref(),
            Some("error=access_denied&state=xyz")
        );
    }

    /// A folder in the system temp directory that no other test uses.
    fn temp_dir(name: &str) -> std::path::PathBuf {
        let path =
            std::env::temp_dir().join(format!("cassette-lib-test-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        path
    }

    #[test]
    fn the_instance_lock_is_taken_once_and_released_when_dropped() {
        let directory = temp_dir("lock");
        let first = claim_single_instance(&directory);
        assert!(first.is_some(), "the first copy takes the lock");
        // The second copy waits out the retry window before deciding, which is the point:
        // a copy that is closing needs a moment to let go.
        assert!(
            claim_single_instance(&directory).is_none(),
            "a second copy must not take a held lock"
        );
        drop(first);
        assert!(
            claim_single_instance(&directory).is_some(),
            "the lock is free once the holder drops it"
        );
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn no_lock_is_taken_when_the_folder_cannot_be_made() {
        let file = std::env::temp_dir().join(format!(
            "cassette-lib-test-{}-not-a-folder",
            std::process::id()
        ));
        std::fs::write(&file, b"not a folder").unwrap();
        // A path whose parent is a file cannot be created, so there is nothing to lock.
        assert!(claim_single_instance(&file.join("app-data")).is_none());
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn a_chosen_executable_has_to_be_a_file() {
        let missing = std::path::PathBuf::from("cassette-no-such-file/soloist.exe");
        let error = verify_executable_choice(&missing).unwrap_err();
        assert!(error.contains("There is no file at"), "error was {error}");

        let directory = temp_dir("exe-directory");
        std::fs::create_dir_all(&directory).unwrap();
        let error = verify_executable_choice(&directory).unwrap_err();
        assert!(error.contains("is not a file"), "error was {error}");
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn only_opens_known_destinations() {
        assert!(url_is_allowed(
            "https://accounts.spotify.com/authorize?client_id=1&response_type=code"
        ));
        assert!(url_is_allowed("https://developer.spotify.com/dashboard"));
        assert!(url_is_allowed("https://open.spotify.com/track/4"));
        // The version pill's destination: the app's own release page, and nothing near it.
        assert!(url_is_allowed(
            "https://github.com/eyadmkv/cassette/releases/latest"
        ));
        assert!(!url_is_allowed("https://github.com/eyadmkv/cassette"));
        assert!(!url_is_allowed(
            "https://github.com/eyadmkv/cassettex/releases"
        ));
        assert!(!url_is_allowed(
            "https://open.spotify.com.evil.example/track/4"
        ));
        assert!(!url_is_allowed("https://example.com/"));
        assert!(!url_is_allowed(
            "https://accounts.spotify.com/authorize\" --flag"
        ));
        assert!(!url_is_allowed("file:///C:/Windows/System32/calc.exe"));
    }
}
