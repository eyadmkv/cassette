#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The Windows installer runs this once so the app is ready the moment it
    // opens. It is the same fetch the app falls back to on first launch.
    if std::env::args().any(|argument| argument == "--install-soloist") {
        std::process::exit(cassette_lib::install_soloist_headless());
    }
    // The person installing said no. Record it, so the app never downloads
    // behind their back later.
    if std::env::args().any(|argument| argument == "--decline-soloist") {
        std::process::exit(cassette_lib::decline_soloist_headless());
    }
    // The Windows proof job saves a key and needs to see the engine take it,
    // which it cannot do by clicking Settings.
    if std::env::args().any(|argument| argument == "--key-change-probe") {
        let key = std::env::var("CASSETTE_KEY_PROBE").unwrap_or_default();
        let code = tauri::Builder::default()
            .build(tauri::generate_context!())
            .map(|app| cassette_lib::key_change_headless(app.handle(), &key))
            .unwrap_or(1);
        std::process::exit(code);
    }

    cassette_lib::run();
}
