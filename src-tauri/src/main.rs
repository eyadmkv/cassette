#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Kept for the dormant Soloist path and for the Windows proof job. The
    // installer no longer calls it: Cassette plays through Spotify's own player.
    if std::env::args().any(|argument| argument == "--install-soloist") {
        std::process::exit(cassette_lib::install_soloist_headless());
    }
    // Recorded refusal, for the dormant Soloist path. Nothing offers Soloist
    // any more, so nothing writes this in normal use.
    if std::env::args().any(|argument| argument == "--decline-soloist") {
        std::process::exit(cassette_lib::decline_soloist_headless());
    }
    // The Windows proof job saves a key and needs to see the engine take it,
    // which it cannot do by clicking Settings.
    if std::env::args().any(|argument| argument == "--key-change-probe") {
        std::process::exit(cassette_lib::run_key_change_probe());
    }
    // The Windows proof job needs to see the single-instance lock without
    // opening a window that would have to be closed by hand.
    if std::env::args().any(|argument| argument == "--single-instance-probe") {
        std::process::exit(cassette_lib::run_single_instance_probe());
    }

    cassette_lib::run();
}
