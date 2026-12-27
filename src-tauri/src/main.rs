#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // The Windows installer runs this once so the app is ready the moment it
    // opens. It is the same fetch the app falls back to on first launch.
    if std::env::args().any(|argument| argument == "--install-soloist") {
        // `--force` replaces an installed build, which is what a person pressing
        // Download in Settings asks for.
        let force = std::env::args().any(|argument| argument == "--force");
        std::process::exit(cassette_lib::install_soloist_headless(force));
    }
    // The person installing said no. Record it, so the app never downloads
    // behind their back later.
    if std::env::args().any(|argument| argument == "--decline-soloist") {
        std::process::exit(cassette_lib::decline_soloist_headless());
    }
    // The Windows proof job saves a key and needs to see the engine take it,
    // which it cannot do by clicking Settings.
    if std::env::args().any(|argument| argument == "--key-change-probe") {
        std::process::exit(cassette_lib::run_key_change_probe());
    }
    // The Windows proof job needs to see what Cassette would do about the
    // Soloist download when nobody has been asked.
    if std::env::args().any(|argument| argument == "--consent-probe") {
        std::process::exit(cassette_lib::run_consent_probe());
    }
    // The Windows proof job needs to see the single-instance lock without
    // opening a window that would have to be closed by hand.
    if std::env::args().any(|argument| argument == "--single-instance-probe") {
        std::process::exit(cassette_lib::run_single_instance_probe());
    }
    // The Windows proof job needs to see whether the manual-key path lets the
    // engine start when Cassette holds no key of its own.
    if std::env::args().any(|argument| argument == "--manual-key-probe") {
        std::process::exit(cassette_lib::run_manual_key_probe());
    }

    cassette_lib::run();
}
