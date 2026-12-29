//! The tray icon and what closing the window means.
//!
//! Closing quits by default, which is what he asked for. The tray exists only for someone who has
//! chosen to keep the app playing in it, so the icon is created when that setting says so and
//! removed when it says otherwise - no restart, and no icon for a person who never asked for one.
//!
//! The notice is shown once, on the first close while something is playing, and never again after
//! it has been answered, whichever way it was answered. Nothing is shown when nothing is playing:
//! a warning about losing music that is not playing is noise.

use std::fs;
use std::path::PathBuf;

use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

const TRAY_ID: &str = "cassette";

/// Sent to the tray window the moment it is shown, so it asks for the tape it is about to draw.
const MINI_OPEN_EVENT: &str = "cassette://mini-open";

/// The gap between the strip and the edge of the monitor, and the height it clears
/// above the click.
const EDGE_GAP: f64 = 8.0;

/// The tray window's label, as it is declared in tauri.conf.json.
pub const MINI_WINDOW: &str = "tray";

/// What closing the window does, and whether the one-time notice has been answered.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Behaviour {
    /// Keep playing in the tray instead of quitting when the window closes.
    pub keep_in_tray: bool,
    /// The notice has been shown and answered.
    pub notice_seen: bool,
}

fn path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("window.json"))
}

/// The stored behaviour, or the default when nothing has been chosen yet.
///
/// Read by hand rather than through a derive: serde_json is already a dependency here, and a
/// two-field file is not worth a second one. A file that is missing, unreadable or nonsense is
/// the default, because the default is the safe answer (quit) and not the one that keeps the
/// app running in the background.
pub fn read(app: &AppHandle) -> Behaviour {
    let text = path(app).and_then(|path| fs::read_to_string(path).ok());
    let Some(value) = text.and_then(|text| serde_json::from_str::<Value>(&text).ok()) else {
        return Behaviour::default();
    };
    Behaviour {
        keep_in_tray: value
            .get("keepInTray")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        notice_seen: value
            .get("noticeSeen")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    }
}

/// Store the behaviour. Called from the page, so it is a command's job, not this module's.
pub fn write(app: &AppHandle, behaviour: Behaviour) -> Result<(), String> {
    let path =
        path(app).ok_or_else(|| "Cassette could not locate its app data folder.".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("could not make {}: {error}", parent.display()))?;
    }
    let text = json!({
        "keepInTray": behaviour.keep_in_tray,
        "noticeSeen": behaviour.notice_seen,
    })
    .to_string();
    fs::write(&path, text).map_err(|error| format!("could not write {}: {error}", path.display()))
}

/// Bring the main window back, from the tray menu.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Where the strip goes for a click at `point`, on a monitor that starts at `origin`
/// and measures `bounds`. Everything is physical pixels.
///
/// The monitor's own origin is part of the answer. A second display does not start at
/// (0, 0), so clamping to `8..bounds - 8` alone drags the strip onto the primary
/// monitor's coordinate space and leaves it there. Pure, so the arithmetic can be
/// tested without a display.
fn popup_origin(
    point: (f64, f64),
    window: (f64, f64),
    origin: (f64, f64),
    bounds: (f64, f64),
) -> (f64, f64) {
    let (width, height) = window;
    let left = origin.0 + EDGE_GAP;
    let top = origin.1 + EDGE_GAP;
    let right = origin.0 + bounds.0 - width - EDGE_GAP;
    let bottom = origin.1 + bounds.1 - height - EDGE_GAP;
    let x = point.0 - width / 2.0;
    let y = point.1 - height - EDGE_GAP;
    (
        x.clamp(left, right.max(left)),
        y.clamp(top, bottom.max(top)),
    )
}

/// Write one diagnostic line about where the strip was placed, when asked to.
///
/// Opt-in only: `CASSETTE_TRAY_LOG` names the file to append to. This used to write
/// to `tray-position.log` in the app's data folder on every click, with no cap, no
/// rotation and no way to turn it off, which is a file that grows for as long as
/// somebody keeps clicking the icon.
fn log_position(line: &str) {
    let Some(target) = std::env::var_os("CASSETTE_TRAY_LOG") else {
        return;
    };
    if target.is_empty() {
        return;
    }
    let path = PathBuf::from(target);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        use std::io::Write;
        let _ = file.write_all(line.as_bytes());
    }
}

/// Open the tray window above the icon, or put it away if it is already up.
///
/// Everything here is in physical pixels, because that is what the click and the monitor report:
/// mixing them with logical units puts the window in the wrong place on any display that is not
/// at 100%. A click point is used when there is one, so the strip sits over the icon it came
/// from; without one it opens where it last was.
fn toggle_mini(app: &AppHandle, at: Option<tauri::PhysicalPosition<f64>>) {
    let Some(window) = app.get_webview_window(MINI_WINDOW) else {
        // The strip should always exist. If it does not, a click that does nothing is the
        // worst answer available: open the window instead, so the click still does something.
        show_main(app);
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    if let Some(point) = at {
        let size = window
            .outer_size()
            .unwrap_or(tauri::PhysicalSize::new(380, 164));
        let width = f64::from(size.width);
        let height = f64::from(size.height);
        // The monitor the click landed on, not the one the window is on: the window is
        // hidden before it is placed, so its own monitor is wherever it last opened.
        let monitor = app
            .monitor_from_point(point.x, point.y)
            .ok()
            .flatten()
            .or_else(|| window.current_monitor().ok().flatten());
        let (x, y) = match monitor.as_ref() {
            Some(monitor) => {
                let bounds = monitor.size();
                let origin = monitor.position();
                popup_origin(
                    (point.x, point.y),
                    (width, height),
                    (f64::from(origin.x), f64::from(origin.y)),
                    (f64::from(bounds.width), f64::from(bounds.height)),
                )
            }
            None => (point.x - width / 2.0, point.y - height - EDGE_GAP),
        };
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
        // Written down because the only honest test of this is on a real display, at whatever
        // scaling it happens to run: when it opens in the wrong place, these numbers say
        // whether the click, the window or the monitor was the one that lied.
        let note = monitor
            .as_ref()
            .map(|monitor| {
                let bounds = monitor.size();
                format!(
                    "{}x{}@{:?}",
                    bounds.width,
                    bounds.height,
                    monitor.position()
                )
            })
            .unwrap_or_else(|| "no monitor".to_string());
        log_position(&format!(
            "click {:.0},{:.0} window {}x{} at {:.0},{:.0} monitor {}\n",
            point.x, point.y, size.width, size.height, x, y, note
        ));
    }
    let _ = window.show();
    let _ = window.set_focus();
    // Tell the page it has been opened. A window shown by the OS does not fire the page's own
    // visibility or focus events - the document was never hidden from its point of view - so
    // without this the popup draws whatever it asked for at launch, which is the empty deck it
    // was born with, while the window behind it plays.
    let _ = window.emit(MINI_OPEN_EVENT, ());
}

/// Create the icon if it is wanted, remove it if it is not.
pub fn apply(app: &AppHandle) -> Result<(), String> {
    if read(app).keep_in_tray {
        install(app)
    } else {
        remove(app);
        Ok(())
    }
}

fn install(app: &AppHandle) -> Result<(), String> {
    if app.tray_by_id(TRAY_ID).is_some() {
        return Ok(());
    }
    let player = MenuItem::with_id(app, "player", "Player", true, None::<&str>)
        .map_err(|error| format!("could not build the tray menu: {error}"))?;
    let show = MenuItem::with_id(app, "show", "Show Cassette", true, None::<&str>)
        .map_err(|error| format!("could not build the tray menu: {error}"))?;
    let quit = MenuItem::with_id(app, "quit", "Quit Cassette", true, None::<&str>)
        .map_err(|error| format!("could not build the tray menu: {error}"))?;
    let menu = Menu::with_items(app, &[&player, &show, &quit])
        .map_err(|error| format!("could not build the tray menu: {error}"))?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        // A left click opens the mini player; the menu is on the right button.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "player" => toggle_mini(app, None),
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                position,
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_mini(tray.app_handle(), Some(position));
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder
        .build(app)
        .map(|_| ())
        .map_err(|error| format!("could not put Cassette in the tray: {error}"))
}

fn remove(app: &AppHandle) {
    let _ = app.remove_tray_by_id(TRAY_ID);
}

/// What the window should do with a close request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseAction {
    /// Hide the window and keep playing.
    Hide,
    /// Ask once, because something is playing and closing would stop it.
    Ask,
    /// Quit.
    Quit,
}

/// Decide from the stored behaviour and whether music is playing. Pure, so the rule is testable
/// without a window: hiding only when asked to, asking only when there is something to lose.
pub fn close_action(behaviour: Behaviour, playing: bool) -> CloseAction {
    if behaviour.keep_in_tray {
        CloseAction::Hide
    } else if playing && !behaviour.notice_seen {
        CloseAction::Ask
    } else {
        CloseAction::Quit
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn behaviour(keep_in_tray: bool, notice_seen: bool) -> Behaviour {
        Behaviour {
            keep_in_tray,
            notice_seen,
        }
    }

    #[test]
    fn closing_quits_by_default() {
        assert_eq!(
            close_action(behaviour(false, false), false),
            CloseAction::Quit
        );
    }

    #[test]
    fn the_notice_is_asked_once_and_only_while_something_plays() {
        assert_eq!(
            close_action(behaviour(false, false), true),
            CloseAction::Ask
        );
        assert_eq!(
            close_action(behaviour(false, true), true),
            CloseAction::Quit
        );
        assert_eq!(
            close_action(behaviour(false, false), false),
            CloseAction::Quit
        );
    }

    #[test]
    fn the_strip_stays_on_the_monitor_the_click_came_from() {
        // A display to the right of the primary. The clamp has to start at that display's
        // own origin, or the strip is pulled back to the primary monitor's coordinates.
        assert_eq!(
            popup_origin(
                (2320.0, 40.0),
                (380.0, 164.0),
                (1920.0, 0.0),
                (1920.0, 1080.0)
            ),
            (2130.0, 8.0)
        );
        // A display to the left, whose origin is negative.
        assert_eq!(
            popup_origin(
                (-100.0, 30.0),
                (380.0, 164.0),
                (-1920.0, 0.0),
                (1920.0, 1080.0)
            ),
            (-388.0, 8.0)
        );
        // A display below the primary, whose origin is positive in y only.
        assert_eq!(
            popup_origin(
                (400.0, 1100.0),
                (380.0, 164.0),
                (0.0, 1080.0),
                (1920.0, 1080.0)
            ),
            (210.0, 1088.0)
        );
    }

    #[test]
    fn a_click_in_the_middle_of_the_primary_is_unchanged() {
        assert_eq!(
            popup_origin(
                (960.0, 1070.0),
                (380.0, 164.0),
                (0.0, 0.0),
                (1920.0, 1080.0)
            ),
            (770.0, 898.0)
        );
    }

    #[test]
    fn a_display_smaller_than_the_strip_pins_it_to_the_corner() {
        assert_eq!(
            popup_origin((150.0, 110.0), (380.0, 164.0), (0.0, 0.0), (300.0, 120.0)),
            (8.0, 8.0)
        );
    }

    #[test]
    fn keeping_it_in_the_tray_hides_the_window_without_asking() {
        assert_eq!(
            close_action(behaviour(true, false), true),
            CloseAction::Hide
        );
        assert_eq!(
            close_action(behaviour(true, true), false),
            CloseAction::Hide
        );
    }
}
