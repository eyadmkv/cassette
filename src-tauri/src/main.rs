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
    cassette_lib::run();
}
