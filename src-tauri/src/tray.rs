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
use tauri::{AppHandle, Manager};

const TRAY_ID: &str = "cassette";

/// The tray window's label, as it is declared in tauri.conf.json.
pub const MINI_WINDOW: &str = "tray";

/// What closing the window does, and whether the one-time notice has been answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Behaviour {
    /// Keep playing in the tray instead of quitting when the window closes.
    pub keep_in_tray: bool,
    /// The notice has been shown and answered.
    pub notice_seen: bool,
}

impl Default for Behaviour {
    fn default() -> Self {
        Self {
            keep_in_tray: false,
            notice_seen: false,
        }
    }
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
        let mut x = point.x - width / 2.0;
        let mut y = point.y - height - 8.0;
        if let Ok(Some(monitor)) = window.current_monitor() {
            let bounds = monitor.size();
            let max_x = f64::from(bounds.width) - width - 8.0;
            let max_y = f64::from(bounds.height) - height - 8.0;
            x = x.clamp(8.0, max_x.max(8.0));
            y = y.clamp(8.0, max_y.max(8.0));
        }
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
        // Written down because the only honest test of this is on a real display, at whatever
        // scaling it happens to run: when it opens in the wrong place, these four numbers say
        // whether the click, the window or the monitor was the one that lied.
        let bounds = window
            .current_monitor()
            .ok()
            .flatten()
            .map(|monitor| {
                let size = monitor.size();
                format!("{}x{}@{:?}", size.width, size.height, monitor.position())
            })
            .unwrap_or_else(|| "no monitor".to_string());
        let line = format!(
            "click {:.0},{:.0} window {}x{} at {:.0},{:.0} monitor {}\n",
            point.x, point.y, size.width, size.height, x, y, bounds
        );
        if let Some(dir) = app.path().app_data_dir().ok() {
            let _ = fs::create_dir_all(&dir);
            if let Ok(mut file) = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(dir.join("tray-position.log"))
            {
                use std::io::Write;
                let _ = file.write_all(line.as_bytes());
            }
        }
    }
    let _ = window.show();
    let _ = window.set_focus();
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
        // A left click brings the window back; the menu is on the right button.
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
