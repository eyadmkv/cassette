//! The taskbar thumbnail's transport row: previous, play or pause, next.
//!
//! Windows draws this row itself, in the thumbnail preview of the window's taskbar button, so it
//! works while the window is minimised and the page is not in the path at all. That puts the
//! drawing here and the rules that decide what to draw in `src/lib/taskbar.ts`: this module owns
//! the window handle, the three buttons and the four icons, and the page owns what the row says.
//!
//! A press comes back to the window as a click notification and leaves as
//! `cassette://taskbar-action` carrying `{ action }`, which is the vocabulary the page already
//! answers for the tray window, so the two shells cannot drift apart.

// Off Windows there is nothing to draw on, so the drawing code has no caller there. It is not
// dead: it is what the Windows build draws with, and the tests below exercise it everywhere.
#![cfg_attr(not(windows), allow(dead_code))]

use serde_json::Value;
use tauri::AppHandle;

/// The window whose taskbar button carries the row: the only window that has one.
const MAIN_WINDOW: &str = "main";

/// The event a press leaves on. `TASKBAR_ACTION_EVENT` in `src/lib/taskbar.ts` is the same
/// string; the two halves are written in different languages, so the spelling lives in both.
pub const ACTION_EVENT: &str = "cassette://taskbar-action";

/// What a press on each button asks for, in the three words the page accepts.
const ACTION_PREVIOUS: &str = "previous";
const ACTION_TOGGLE: &str = "toggle";
const ACTION_NEXT: &str = "next";

/// The button ids. Windows reports a click as WM_COMMAND with the id in the low word, so they
/// have to fit in sixteen bits, and they sit far above any menu id the app could use because a
/// menu and this row deliver the same message to the same window.
const BUTTON_PREVIOUS: u32 = 40_001;
const BUTTON_TOGGLE: u32 = 40_002;
const BUTTON_NEXT: u32 = 40_003;

/// The notification code a thumbnail button click carries in the high word of wParam. It is
/// THBN_CLICKED from the Windows headers, written out because the decode has to be testable on a
/// machine that is not Windows; the Windows build asserts the two are the same number.
const THBN_CLICKED_CODE: u32 = 0x1800;

/// The box the glyphs are described in. Every shape below is a predicate over this square, and
/// is scaled to whatever size the display's DPI asks for.
const GLYPH_UNITS: f32 = 16.0;

/// The size of a thumbnail button's icon at 96 DPI, in pixels.
const GLYPH_BASE: u32 = 16;

/// The largest icon worth drawing: a 400% display asks for 64 pixels and nothing asks for more.
const GLYPH_LIMIT: u32 = 64;

/// The chip the glyphs are printed on, and the printing itself: `--color-chip` and `--on-chip`
/// in `src/styles.css`, the pair the app's own transport keys use. It is also the only pair that
/// reads on both themes, because a bare white glyph disappears into the light theme's thumbnail
/// and a bare dark one disappears into the dark theme's.
const CHIP: [u8; 3] = [0x15, 0x17, 0x1a];
const PRINT: [u8; 3] = [0xff, 0xff, 0xff];

/// How many samples per axis a pixel is given. Four is sixteen samples: enough for an edge that
/// reads as a smooth line at sixteen pixels without costing anything worth measuring.
const SAMPLES: u32 = 4;

// ---------------------------------------------------------------------------
// The contract with the page
// ---------------------------------------------------------------------------

/// What the page says the row should draw.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    pub visible: bool,
    pub playing: bool,
    pub tooltip: String,
}

impl Row {
    /// Read the row the page sent. Every field has a safe answer: a row that cannot be read is a
    /// row that is not drawn, because a button that cannot work is worse than no button, and an
    /// empty tooltip still needs a line to show.
    pub fn from_json(row: &Value) -> Row {
        Row {
            visible: row.get("visible").and_then(Value::as_bool).unwrap_or(false),
            playing: row.get("playing").and_then(Value::as_bool).unwrap_or(false),
            tooltip: row
                .get("tooltip")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|text| !text.is_empty())
                .unwrap_or("Cassette")
                .to_string(),
        }
    }
}

/// Which action a button id asks for, if it is one of ours.
fn action_for(button: u32) -> Option<&'static str> {
    match button {
        BUTTON_PREVIOUS => Some(ACTION_PREVIOUS),
        BUTTON_TOGGLE => Some(ACTION_TOGGLE),
        BUTTON_NEXT => Some(ACTION_NEXT),
        _ => None,
    }
}

/// The button id inside a WM_COMMAND wParam, when that message is a click on one of our buttons.
///
/// The high word is the notification code and the low word is the id. Any other notification
/// from the same window is somebody else's message and is passed on untouched.
fn clicked_button(wparam: usize) -> Option<u32> {
    let code = ((wparam >> 16) & 0xffff) as u32;
    if code != THBN_CLICKED_CODE {
        return None;
    }
    Some((wparam & 0xffff) as u32)
}

/// A tooltip in the fixed array the button structure carries: at most 259 UTF-16 units and the
/// null that ends them, cut where a character ends so a surrogate pair is never half written.
fn tooltip_units(text: &str) -> [u16; 260] {
    const CAPACITY: usize = 259;

    let mut units = [0u16; 260];
    let mut written = 0;
    for character in text.chars() {
        let mut encoded = [0u16; 2];
        let encoded = character.encode_utf16(&mut encoded);
        if written + encoded.len() > CAPACITY {
            break;
        }
        units[written..written + encoded.len()].copy_from_slice(encoded);
        written += encoded.len();
    }
    units
}

// ---------------------------------------------------------------------------
// The glyphs
// ---------------------------------------------------------------------------

/// The four pictures the row can show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Glyph {
    Previous,
    Play,
    Pause,
    Next,
}

/// The middle button draws a pause while the music plays and a play while it does not.
fn toggle_glyph(playing: bool) -> Glyph {
    if playing {
        Glyph::Pause
    } else {
        Glyph::Play
    }
}

/// Whether a point in the sixteen-unit box is inside a glyph.
fn inside(glyph: Glyph, x: f32, y: f32) -> bool {
    match glyph {
        Glyph::Play => triangle(x, y, (5.5, 3.5), (5.5, 12.5), (12.5, 8.0)),
        Glyph::Pause => block(x, y, 4.5, 3.5, 7.0, 12.5) || block(x, y, 9.0, 3.5, 11.5, 12.5),
        Glyph::Previous => {
            block(x, y, 3.5, 3.5, 5.0, 12.5)
                || triangle(x, y, (12.5, 3.5), (12.5, 12.5), (5.8, 8.0))
        }
        Glyph::Next => {
            block(x, y, 11.0, 3.5, 12.5, 12.5)
                || triangle(x, y, (3.5, 3.5), (3.5, 12.5), (10.2, 8.0))
        }
    }
}

/// A filled axis-aligned rectangle, edges included.
fn block(x: f32, y: f32, left: f32, top: f32, right: f32, bottom: f32) -> bool {
    left <= x && x <= right && top <= y && y <= bottom
}

/// A filled triangle, edges included, by the three half planes through its sides.
fn triangle(x: f32, y: f32, a: (f32, f32), b: (f32, f32), c: (f32, f32)) -> bool {
    fn side(p: (f32, f32), a: (f32, f32), b: (f32, f32)) -> f32 {
        (p.0 - b.0) * (a.1 - b.1) - (a.0 - b.0) * (p.1 - b.1)
    }

    let p = (x, y);
    let first = side(p, a, b);
    let second = side(p, b, c);
    let third = side(p, c, a);
    let negative = first < 0.0 || second < 0.0 || third < 0.0;
    let positive = first > 0.0 || second > 0.0 || third > 0.0;
    !(negative && positive)
}

/// The rounded square the glyph is printed on: the app's transport key, at thumbnail size.
fn chip(x: f32, y: f32) -> bool {
    const RADIUS: f32 = 2.6;

    if !block(x, y, 0.75, 0.75, 15.25, 15.25) {
        return false;
    }
    let centre_x = x.clamp(0.75 + RADIUS, 15.25 - RADIUS);
    let centre_y = y.clamp(0.75 + RADIUS, 15.25 - RADIUS);
    let dx = x - centre_x;
    let dy = y - centre_y;
    dx * dx + dy * dy <= RADIUS * RADIUS
}

/// How much of each pixel a shape covers, as 0 to 1, by counting samples inside it.
fn coverage(size: u32, scale: f32, shape: impl Fn(f32, f32) -> bool) -> Vec<f32> {
    let step = GLYPH_UNITS / size as f32;
    let centre = GLYPH_UNITS / 2.0;
    let mut out = Vec::with_capacity((size * size) as usize);
    for row in 0..size {
        for column in 0..size {
            let mut hits = 0;
            for sample_y in 0..SAMPLES {
                for sample_x in 0..SAMPLES {
                    let offset_x = (sample_x as f32 + 0.5) / SAMPLES as f32;
                    let offset_y = (sample_y as f32 + 0.5) / SAMPLES as f32;
                    let unit_x = (column as f32 + offset_x) * step;
                    let unit_y = (row as f32 + offset_y) * step;
                    let unit_x = (unit_x - centre) * scale + centre;
                    let unit_y = (unit_y - centre) * scale + centre;
                    if shape(unit_x, unit_y) {
                        hits += 1;
                    }
                }
            }
            out.push(hits as f32 / (SAMPLES * SAMPLES) as f32);
        }
    }
    out
}

/// One glyph as the pixels of a 32-bit icon: premultiplied BGRA, top row first, the order a DIB
/// hands to Windows. The chip goes down first and the glyph is printed over it.
pub fn glyph_pixels(glyph: Glyph, size: u32) -> Vec<u8> {
    let size = size.clamp(GLYPH_BASE, GLYPH_LIMIT);
    let keys = coverage(size, 1.0, chip);
    // The glyph is drawn a little smaller than the key so the printing keeps a margin.
    let print = coverage(size, 0.78, |x, y| inside(glyph, x, y));

    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for index in 0..(size * size) as usize {
        let over_key = keys[index];
        let over_print = print[index];
        let alpha = over_print + over_key * (1.0 - over_print);
        if alpha <= 0.0 {
            out.extend_from_slice(&[0, 0, 0, 0]);
            continue;
        }
        let mut channel = [0u8; 3];
        for (slot, (ink, paper)) in channel.iter_mut().zip(PRINT.iter().zip(CHIP.iter())) {
            let premultiplied = *ink as f32 / 255.0 * over_print
                + *paper as f32 / 255.0 * over_key * (1.0 - over_print);
            *slot = (premultiplied * 255.0).round().clamp(0.0, 255.0) as u8;
        }
        let alpha = (alpha * 255.0).round() as u8;
        out.extend_from_slice(&[channel[2], channel[1], channel[0], alpha]);
    }
    out
}

// ---------------------------------------------------------------------------
// The row on the window
// ---------------------------------------------------------------------------

/// Put the row on the window. Called once, from the app's setup, on the thread that owns it.
pub fn install(app: &AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        windows_row::install(app)
    }
    #[cfg(not(windows))]
    {
        // Every other platform has its own idea of a taskbar, and none of them is this one.
        let _ = app;
        Ok(())
    }
}

/// Draw the row, or take it away. Runs on the thread that owns the window.
pub fn apply(row: &Row) -> Result<(), String> {
    #[cfg(windows)]
    {
        windows_row::apply(row)
    }
    #[cfg(not(windows))]
    {
        let _ = row;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

#[cfg(windows)]
mod windows_row {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;

    use tauri::{Emitter, Manager};
    use windows::core::{Interface, GUID};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, GetDC, GetDeviceCaps, ReleaseDC, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ, LOGPIXELSX,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList, ITaskbarList3, RemoveWindowSubclass, SetWindowSubclass,
        THBF_ENABLED, THBF_HIDDEN, THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIconIndirect, DestroyIcon, HICON, ICONINFO, WM_COMMAND, WM_NCDESTROY,
    };

    use super::{
        action_for, clicked_button, glyph_pixels, toggle_glyph, tooltip_units, Glyph, Row,
        ACTION_EVENT, BUTTON_NEXT, BUTTON_PREVIOUS, BUTTON_TOGGLE, GLYPH_BASE, GLYPH_LIMIT,
        MAIN_WINDOW,
    };

    /// The taskbar's class, which Windows does not publish as a constant in the bindings.
    /// CLSID_TaskbarList, the object behind ITaskbarList, ITaskbarList2 and ITaskbarList3.
    const CLSID_TASKBAR_LIST: GUID = GUID::from_u128(0x56fdf344_fd6d_11d0_958a_006097c9a090);

    /// The id the window procedure is registered under, so it can be taken out again.
    const SUBCLASS_ID: usize = 0xca55_0001;

    // The row for this window. It lives on the thread that created the window, because that is
    // the thread the interface and the window procedure belong to, and because a COM interface
    // is not something to hand to another thread.
    thread_local! {
        static INSTALLED: RefCell<Option<Installed>> = const { RefCell::new(None) };
    }

    /// Where a press is answered. Set once, when the row is installed.
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

    /// Whether a press still has somewhere to go. The window procedure runs while the app is
    /// coming down as well, and an event sent then would be a message to a page that is gone.
    static LIVE: AtomicBool = AtomicBool::new(false);

    /// The four icons, built once and handed to the taskbar on every update.
    struct Icons {
        previous: HICON,
        play: HICON,
        pause: HICON,
        next: HICON,
    }

    impl Drop for Icons {
        fn drop(&mut self) {
            for icon in [self.previous, self.play, self.pause, self.next] {
                // SAFETY: each icon was created here and is destroyed once, on the thread that
                // created it, when the window it belongs to has gone.
                unsafe {
                    let _ = DestroyIcon(icon);
                }
            }
        }
    }

    struct Installed {
        list: ITaskbarList3,
        hwnd: HWND,
        icons: Icons,
        /// Whether the toolbar exists yet. Windows lets a window add its buttons once and change
        /// them after that, so the first row adds and every later row updates.
        added: bool,
    }

    impl Installed {
        /// The three buttons for this row, in the order Windows shows them.
        fn buttons(&self, row: &Row) -> [THUMBBUTTON; 3] {
            let tip = tooltip_units(&row.tooltip);
            let middle = match toggle_glyph(row.playing) {
                Glyph::Pause => self.icons.pause,
                _ => self.icons.play,
            };
            [
                button(BUTTON_PREVIOUS, self.icons.previous, &tip, row.visible),
                button(BUTTON_TOGGLE, middle, &tip, row.visible),
                button(BUTTON_NEXT, self.icons.next, &tip, row.visible),
            ]
        }
    }

    /// One button, drawn or hidden.
    fn button(id: u32, icon: HICON, tip: &[u16; 260], visible: bool) -> THUMBBUTTON {
        if visible {
            THUMBBUTTON {
                dwMask: THB_FLAGS | THB_ICON | THB_TOOLTIP,
                iId: id,
                iBitmap: 0,
                hIcon: icon,
                szTip: *tip,
                dwFlags: THBF_ENABLED,
            }
        } else {
            // A row nobody wants is hidden, not removed: Windows cannot take a button back out
            // of a toolbar without the window being created again, so a row that comes and goes
            // is the same three buttons with their flags changed.
            THUMBBUTTON {
                dwMask: THB_FLAGS,
                iId: id,
                iBitmap: 0,
                hIcon: icon,
                szTip: [0u16; 260],
                dwFlags: THBF_HIDDEN,
            }
        }
    }

    pub(super) fn install(app: &tauri::AppHandle) -> Result<(), String> {
        let window = app.get_webview_window(MAIN_WINDOW).ok_or_else(|| {
            "Cassette could not find the window to put a taskbar row on.".to_string()
        })?;
        let hwnd = window
            .hwnd()
            .map_err(|error| format!("Cassette could not read its window handle: {error}"))?;

        // The window's thread already has COM: tao initialises it before a window exists. Asking
        // again costs nothing and answers S_FALSE, and it covers a build where it did not.
        // SAFETY: the apartment is per thread, and this is the thread that will use the object.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }

        // SAFETY: the class is the shell's taskbar list, the interface is the one it publishes,
        // and the object is used from this thread only.
        let list: ITaskbarList3 = unsafe {
            CoCreateInstance(
                &CLSID_TASKBAR_LIST,
                None::<&windows::core::IUnknown>,
                CLSCTX_INPROC_SERVER,
            )
        }
        .map_err(|error| {
            format!(
                "Cassette could not reach the Windows taskbar: {}",
                error.message()
            )
        })?;
        let base: ITaskbarList = list.cast().map_err(|error| {
            format!(
                "Cassette could not reach the Windows taskbar: {}",
                error.message()
            )
        })?;
        // SAFETY: HrInit is the object's own initialiser and is called once, before any method.
        unsafe { base.HrInit() }.map_err(|error| {
            format!(
                "Cassette could not reach the Windows taskbar: {}",
                error.message()
            )
        })?;

        let icons = Icons::build(hwnd)?;
        let _ = APP.set(app.clone());
        LIVE.store(true, Ordering::SeqCst);

        // SAFETY: the procedure is valid for the life of the window, the id is ours, and the
        // call is made on the thread that owns the window.
        let subclassed = unsafe { SetWindowSubclass(hwnd, Some(window_proc), SUBCLASS_ID, 0) };
        if !subclassed.as_bool() {
            LIVE.store(false, Ordering::SeqCst);
            return Err("Cassette could not listen for presses on its taskbar row.".to_string());
        }

        INSTALLED.with(|cell| {
            *cell.borrow_mut() = Some(Installed {
                list,
                hwnd,
                icons,
                added: false,
            });
        });
        Ok(())
    }

    pub(super) fn apply(row: &Row) -> Result<(), String> {
        INSTALLED.with(|cell| {
            let mut slot = cell.borrow_mut();
            let Some(installed) = slot.as_mut() else {
                // The window has gone, or never had a row. Nothing to draw on.
                return Ok(());
            };
            let buttons = installed.buttons(row);
            // SAFETY: both calls take the window this object was created for and a full set of
            // three buttons, which is the shape the interface asks for.
            let drawn = unsafe {
                if installed.added {
                    installed
                        .list
                        .ThumbBarUpdateButtons(installed.hwnd, &buttons)
                } else {
                    installed.list.ThumbBarAddButtons(installed.hwnd, &buttons)
                }
            };
            match drawn {
                Ok(()) => {
                    installed.added = true;
                    Ok(())
                }
                // A window with no taskbar button has nowhere to put a row, which is what a
                // hidden window is. The buttons stay unadded, so the next visible row adds them.
                Err(error) => Err(format!(
                    "Cassette could not draw its taskbar row: {}",
                    error.message()
                )),
            }
        })
    }

    impl Icons {
        fn build(hwnd: HWND) -> Result<Icons, String> {
            let size = icon_size(hwnd);
            Ok(Icons {
                previous: icon(Glyph::Previous, size)?,
                play: icon(Glyph::Play, size)?,
                pause: icon(Glyph::Pause, size)?,
                next: icon(Glyph::Next, size)?,
            })
        }
    }

    /// The size Windows draws a thumbnail button at in this window's pixels: sixteen at 96 DPI,
    /// more on a scaled display, so the glyphs are sharp there instead of stretched.
    fn icon_size(hwnd: HWND) -> u32 {
        // SAFETY: the window is alive and the device context is released before this returns.
        let dpi = unsafe {
            let screen = GetDC(Some(hwnd));
            let dpi = GetDeviceCaps(Some(screen), LOGPIXELSX);
            ReleaseDC(Some(hwnd), screen);
            dpi
        };
        let dpi = if dpi > 0 { dpi as u32 } else { 96 };
        ((GLYPH_BASE * dpi + 48) / 96).clamp(GLYPH_BASE, GLYPH_LIMIT)
    }

    /// One glyph as an icon: a 32-bit top-down bitmap with an alpha channel, and the one-bit mask
    /// Windows still wants beside it.
    fn icon(glyph: Glyph, size: u32) -> Result<HICON, String> {
        let pixels = glyph_pixels(glyph, size);
        let header = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size as i32,
                biHeight: -(size as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        // SAFETY: the header describes a bitmap of exactly the size of the buffer copied into it,
        // both bitmaps are released once the icon owns its own copy, and nothing outlives its
        // device context.
        unsafe {
            let screen = GetDC(None);
            let mut bits: *mut c_void = std::ptr::null_mut();
            let colour =
                CreateDIBSection(Some(screen), &header, DIB_RGB_COLORS, &mut bits, None, 0);
            ReleaseDC(None, screen);
            let colour = colour.map_err(|error| {
                format!(
                    "Cassette could not draw its taskbar icons: {}",
                    error.message()
                )
            })?;
            if bits.is_null() {
                let _ = DeleteObject(HGDIOBJ(colour.0));
                return Err("Cassette could not draw its taskbar icons.".to_string());
            }
            std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits as *mut u8, pixels.len());

            let mask = CreateBitmap(size as i32, size as i32, 1, 1, None);
            let info = ICONINFO {
                fIcon: true.into(),
                xHotspot: 0,
                yHotspot: 0,
                hbmMask: mask,
                hbmColor: colour,
            };
            let created = CreateIconIndirect(&info);
            let _ = DeleteObject(HGDIOBJ(mask.0));
            let _ = DeleteObject(HGDIOBJ(colour.0));
            created.map_err(|error| {
                format!(
                    "Cassette could not draw its taskbar icons: {}",
                    error.message()
                )
            })
        }
    }

    /// Answer a press. The event goes out on a thread of its own so the window procedure is never
    /// waiting on the page it just asked a question of.
    fn announce(action: &'static str) {
        if !LIVE.load(Ordering::SeqCst) {
            return;
        }
        let Some(app) = APP.get().cloned() else {
            return;
        };
        let payload = serde_json::json!({ "action": action });
        std::thread::spawn(move || {
            let _ = app.emit_to(MAIN_WINDOW, ACTION_EVENT, payload);
        });
    }

    /// The window's own procedure, which sees a press before the shell does and passes everything
    /// else along untouched.
    ///
    /// Nothing in here may panic: a panic unwinding out of a window procedure ends the process.
    /// So there is no indexing, no unwrapping, and the row is taken out through a borrow that is
    /// allowed to fail.
    unsafe extern "system" fn window_proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        let action = if message == WM_COMMAND {
            clicked_button(wparam.0).and_then(action_for)
        } else {
            None
        };
        if let Some(action) = action {
            announce(action);
        }

        if message == WM_NCDESTROY {
            // The window is going. Stop answering presses first, then take the row apart: the
            // buttons go with the window, the four icons are destroyed rather than left to the
            // process exit, and the procedure leaves the subclass chain so nothing calls back
            // into a window that no longer exists.
            LIVE.store(false, Ordering::SeqCst);
            // SAFETY: the window is still valid at WM_NCDESTROY, and the id is the one it was
            // registered under.
            unsafe {
                let _ = RemoveWindowSubclass(hwnd, Some(window_proc), SUBCLASS_ID);
            }
            let _ = INSTALLED.try_with(|cell| {
                if let Ok(mut slot) = cell.try_borrow_mut() {
                    let _ = slot.take();
                }
            });
        }

        // SAFETY: passing the message to the next procedure in the chain is what the contract
        // for a subclass procedure requires.
        unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn names_the_action_each_button_asks_for() {
        assert_eq!(action_for(BUTTON_PREVIOUS), Some("previous"));
        assert_eq!(action_for(BUTTON_TOGGLE), Some("toggle"));
        assert_eq!(action_for(BUTTON_NEXT), Some("next"));
        // Anything else on the window is not ours to answer.
        assert_eq!(action_for(1), None);
        assert_eq!(action_for(0xffff), None);
    }

    #[test]
    fn reads_a_click_out_of_wm_command() {
        let clicked = |id: usize| (THBN_CLICKED_CODE as usize) << 16 | id;
        assert_eq!(clicked_button(clicked(40_001)), Some(BUTTON_PREVIOUS));
        assert_eq!(clicked_button(clicked(40_003)), Some(BUTTON_NEXT));
        // A different notification from the same window is passed on, not answered.
        assert_eq!(clicked_button(0x0001 << 16 | 40_001), None);
        // A menu command has no notification code at all.
        assert_eq!(clicked_button(40_001), None);
    }

    #[cfg(windows)]
    #[test]
    fn agrees_with_the_headers_on_the_click_notification() {
        assert_eq!(THBN_CLICKED_CODE, windows::Win32::UI::Shell::THBN_CLICKED);
    }

    #[test]
    fn reads_the_row_the_page_sends() {
        let row = Row::from_json(&json!({
            "visible": true,
            "playing": true,
            "tooltip": "Window Seat — The Paper Lanterns",
        }));
        assert!(row.visible);
        assert!(row.playing);
        assert_eq!(row.tooltip, "Window Seat — The Paper Lanterns");
    }

    #[test]
    fn draws_nothing_from_a_row_it_cannot_read() {
        // A row with nothing in it is a row that is not drawn: a button that cannot work is
        // worse than no button. An empty tooltip still gets the app's name.
        let row = Row::from_json(&json!({}));
        assert!(!row.visible);
        assert!(!row.playing);
        assert_eq!(row.tooltip, "Cassette");

        let row = Row::from_json(&json!({ "visible": "yes", "tooltip": "   " }));
        assert!(!row.visible);
        assert_eq!(row.tooltip, "Cassette");
    }

    #[test]
    fn ends_the_tooltip_with_a_null() {
        let units = tooltip_units("Window Seat");
        assert_eq!(units[0], b'W' as u16);
        assert_eq!(units[10], b't' as u16);
        assert_eq!(units[11], 0);
    }

    #[test]
    fn cuts_a_tooltip_too_long_for_the_button() {
        let units = tooltip_units(&"a".repeat(400));
        assert_eq!(units[258], b'a' as u16);
        // 259 units of text and the null that ends it: the array is exactly filled.
        assert_eq!(units[259], 0);
    }

    #[test]
    fn never_cuts_a_character_in_half() {
        // Every one of these is a surrogate pair, so a cut between the two halves would leave
        // the tooltip ending in half a character.
        let units = tooltip_units(&"\u{1F600}".repeat(200));
        assert_eq!(units[256], 0xd83d);
        assert_eq!(units[257], 0xde00);
        assert_eq!(units[258], 0);
    }

    #[test]
    fn draws_a_glyph_at_the_size_it_is_asked_for() {
        for size in [16, 20, 24, 32, 64] {
            let pixels = glyph_pixels(Glyph::Play, size);
            assert_eq!(pixels.len(), (size * size * 4) as usize);
        }
        // A size outside the range the display can ask for is brought into it.
        assert_eq!(
            glyph_pixels(Glyph::Play, 4).len(),
            (GLYPH_BASE * GLYPH_BASE * 4) as usize
        );
    }

    #[test]
    fn leaves_the_corners_of_the_key_empty() {
        let pixels = glyph_pixels(Glyph::Next, 16);
        let alpha = |x: usize, y: usize| pixels[(y * 16 + x) * 4 + 3];
        assert_eq!(alpha(0, 0), 0);
        assert_eq!(alpha(15, 0), 0);
        assert_eq!(alpha(0, 15), 0);
        // And the middle of the key is printed, so the row reads as a button on any thumbnail.
        assert_eq!(alpha(8, 8), 255);
    }

    #[test]
    fn prints_the_pause_while_playing_and_the_play_while_not() {
        assert_eq!(toggle_glyph(true), Glyph::Pause);
        assert_eq!(toggle_glyph(false), Glyph::Play);
    }

    #[test]
    fn every_channel_is_premultiplied() {
        for glyph in [Glyph::Previous, Glyph::Play, Glyph::Pause, Glyph::Next] {
            let pixels = glyph_pixels(glyph, 16);
            for pixel in pixels.chunks(4) {
                for channel in &pixel[0..3] {
                    assert!(
                        *channel <= pixel[3],
                        "a channel brighter than its own alpha"
                    );
                }
            }
        }
    }
}
