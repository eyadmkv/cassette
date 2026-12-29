//! Credential storage for the Spotify refresh token and Soloist API key.
//!
//! On Windows the secret is encrypted with DPAPI (`CryptProtectData`) and written
//! to the app's config directory. DPAPI binds the ciphertext to the current
//! Windows user, so another account on the same machine cannot read it and the
//! app never holds a key of its own.
//!
//! On other platforms, which are for development only, the value is written to
//! the same file unencrypted. That is a deliberate, documented compromise: the
//! shipped product targets Windows, and pretending a portable encryption scheme
//! would be safe here would be worse than saying plainly what it is.

use std::path::{Path, PathBuf};

/// The longest Spotify session that will be stored. A refresh token is a few hundred
/// bytes; anything past this is not one. The IPC command used to accept any length at
/// all, including a string too long to count in the `u32` the Windows API is given.
const MAX_SESSION_LEN: usize = 8 * 1024;

/// A Soloist API key is 1-4096 printable ASCII bytes with no spaces.
const MAX_KEY_LEN: usize = 4096;

/// Whether a string can be a Soloist API key.
fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= MAX_KEY_LEN
        && key.bytes().all(|byte| (0x21..=0x7e).contains(&byte))
}

/// Where the credential file lives. Created on demand.
pub fn credential_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cassette could not locate its settings folder: {e}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Cassette could not create its settings folder: {e}"))?;
    Ok(dir.join("credentials.bin"))
}

pub fn write(app: &tauri::AppHandle, secret: &str) -> Result<(), String> {
    write_to(&credential_file(app)?, secret)
}

fn write_to(path: &Path, secret: &str) -> Result<(), String> {
    if secret.is_empty() {
        return Err("Refusing to store an empty credential.".to_string());
    }
    if secret.len() > MAX_SESSION_LEN {
        return Err("That session is too large to store. Connect again in Settings.".to_string());
    }
    let bytes = platform::seal(secret.as_bytes())?;
    std::fs::write(path, bytes)
        .map_err(|e| format!("Cassette could not save your Spotify session: {e}"))
}

pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    read_from(&credential_file(app)?)
}

fn read_from(path: &Path) -> Result<Option<String>, String> {
    let Some(bytes) = stored_bytes(path, "your Spotify session")? else {
        return Ok(None);
    };
    let plain = platform::open(&bytes)?;
    String::from_utf8(plain)
        .map(Some)
        .map_err(|_| "The stored Spotify session is damaged. Reconnect in Settings.".to_string())
}

pub fn clear(app: &tauri::AppHandle) -> Result<(), String> {
    clear_at(&credential_file(app)?, "your Spotify session")
}

/// Remove a stored secret. A file that is already gone is not an error.
fn clear_at(path: &Path, what: &str) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Cassette could not clear {what}: {e}")),
    }
}

/// The stored bytes, or nothing when there is no file or it is empty.
fn stored_bytes(path: &Path, what: &str) -> Result<Option<Vec<u8>>, String> {
    match std::fs::read(path) {
        Ok(bytes) if bytes.is_empty() => Ok(None),
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Cassette could not read {what}: {e}")),
    }
}

/// Where Cassette stores the user's Soloist API key. This is deliberately
/// separate from the Spotify refresh-token file.
pub fn soloist_key_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cassette could not locate its settings folder: {e}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Cassette could not create its settings folder: {e}"))?;
    Ok(dir.join("soloist-api-key.bin"))
}

/// Store a Soloist API key encrypted with the platform credential protection.
pub fn soloist_key_write(app: &tauri::AppHandle, key: &str) -> Result<(), String> {
    soloist_key_write_to(&soloist_key_file(app)?, key)
}

fn soloist_key_write_to(path: &Path, key: &str) -> Result<(), String> {
    if !valid_key(key) {
        return Err(
            "The Soloist API key must be 1-4096 printable ASCII characters with no spaces."
                .to_string(),
        );
    }
    let bytes = platform::seal(key.as_bytes())?;
    std::fs::write(path, bytes)
        .map_err(|e| format!("Cassette could not save the Soloist API key: {e}"))
}

/// Read the Soloist API key for native provisioning. The key is never returned
/// through IPC to the frontend.
pub fn soloist_key_read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    soloist_key_read_to(&soloist_key_file(app)?)
}

fn soloist_key_read_to(path: &Path) -> Result<Option<String>, String> {
    let Some(bytes) = stored_bytes(path, "the Soloist API key")? else {
        return Ok(None);
    };
    let plain = platform::open(&bytes)?;
    let key = String::from_utf8(plain)
        .map_err(|_| "The saved Soloist API key is damaged. Set it again.".to_string())?;
    if !valid_key(&key) {
        return Err("The saved Soloist API key is invalid. Set it again.".to_string());
    }
    Ok(Some(key))
}

pub fn soloist_key_clear(app: &tauri::AppHandle) -> Result<(), String> {
    clear_at(&soloist_key_file(app)?, "the Soloist API key")
}

#[cfg(windows)]
mod platform {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            data_in: *const DataBlob,
            description: *const u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            data_in: *const DataBlob,
            description: *mut *mut u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(mem: *mut c_void) -> *mut c_void;
    }

    /// Never show a UI prompt from a background call.
    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    fn take(blob: &DataBlob) -> Vec<u8> {
        if blob.pb_data.is_null() || blob.cb_data == 0 {
            return Vec::new();
        }
        // SAFETY: the API filled the blob with `cb_data` bytes it allocated.
        let out =
            unsafe { std::slice::from_raw_parts(blob.pb_data, blob.cb_data as usize).to_vec() };
        // SAFETY: the buffer came from the API and is freed exactly once here.
        unsafe {
            LocalFree(blob.pb_data as *mut c_void);
        }
        out
    }

    /// The length the API counts in, or a refusal rather than a silent truncation.
    fn length_of(bytes: &[u8]) -> Result<u32, String> {
        u32::try_from(bytes.len()).map_err(|_| "That secret is too large to protect.".to_string())
    }

    pub fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
        let input = DataBlob {
            cb_data: length_of(plain)?,
            pb_data: plain.as_ptr() as *mut u8,
        };
        let mut output = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        // SAFETY: both blobs point at live memory for the duration of the call.
        let ok = unsafe {
            CryptProtectData(
                &input as *const DataBlob,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output as *mut DataBlob,
            )
        };
        if ok == 0 {
            return Err("Windows could not encrypt this secret for the current user.".to_string());
        }
        Ok(take(&output))
    }

    pub fn open(cipher: &[u8]) -> Result<Vec<u8>, String> {
        let input = DataBlob {
            cb_data: length_of(cipher)?,
            pb_data: cipher.as_ptr() as *mut u8,
        };
        let mut output = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        // SAFETY: both blobs point at live memory for the duration of the call.
        let ok = unsafe {
            CryptUnprotectData(
                &input as *const DataBlob,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output as *mut DataBlob,
            )
        };
        if ok == 0 {
            return Err(
                "The saved secret can no longer be read on this Windows account.".to_string(),
            );
        }
        Ok(take(&output))
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
        Ok(plain.to_vec())
    }

    pub fn open(cipher: &[u8]) -> Result<Vec<u8>, String> {
        Ok(cipher.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// A file in the system temp folder that no other test uses, removed on drop.
    struct TempFile(PathBuf);

    impl TempFile {
        fn new(name: &str) -> Self {
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let unique = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "cassette-secure-test-{}-{unique}-{name}",
                std::process::id()
            ));
            let _ = std::fs::remove_file(&path);
            Self(path)
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    #[test]
    fn a_session_round_trips_and_clears() {
        let file = TempFile::new("session.bin");
        assert_eq!(read_from(&file.0).unwrap(), None);

        write_to(&file.0, "refresh-token-1").unwrap();
        assert_eq!(
            read_from(&file.0).unwrap().as_deref(),
            Some("refresh-token-1")
        );

        clear_at(&file.0, "your Spotify session").unwrap();
        assert_eq!(read_from(&file.0).unwrap(), None);
        // Clearing what is already gone is not an error.
        clear_at(&file.0, "your Spotify session").unwrap();
    }

    #[test]
    fn a_session_that_is_not_utf8_is_reported_as_damaged() {
        let file = TempFile::new("damaged.bin");
        std::fs::write(&file.0, [0xff, 0xfe, 0x00]).unwrap();
        // On Windows the platform refuses the bytes first; elsewhere the text decode does.
        assert!(read_from(&file.0).is_err());
    }

    #[test]
    fn an_empty_session_file_reads_as_nothing_rather_than_damage() {
        let file = TempFile::new("empty.bin");
        std::fs::write(&file.0, []).unwrap();
        assert_eq!(read_from(&file.0).unwrap(), None);
    }

    #[test]
    fn a_session_is_refused_when_it_is_empty_or_too_large() {
        let file = TempFile::new("length.bin");
        assert!(write_to(&file.0, "").is_err());
        assert!(write_to(&file.0, &"a".repeat(MAX_SESSION_LEN + 1)).is_err());
        // Neither refusal wrote anything.
        assert_eq!(read_from(&file.0).unwrap(), None);
        // The limit itself is allowed.
        write_to(&file.0, &"a".repeat(MAX_SESSION_LEN)).unwrap();
        assert_eq!(
            read_from(&file.0).unwrap().map(|secret| secret.len()),
            Some(MAX_SESSION_LEN)
        );
    }

    #[test]
    fn a_soloist_key_is_printable_ascii_with_no_spaces() {
        assert!(valid_key("aB3-_"));
        assert!(valid_key(&"a".repeat(MAX_KEY_LEN)));
        assert!(!valid_key(""));
        assert!(!valid_key("with space"));
        assert!(!valid_key("tab\there"));
        assert!(!valid_key("caf\u{e9}"));
        assert!(!valid_key(&"a".repeat(MAX_KEY_LEN + 1)));
    }

    #[test]
    fn a_soloist_key_round_trips_and_is_checked_again_on_the_way_back() {
        let file = TempFile::new("key.bin");
        assert_eq!(soloist_key_read_to(&file.0).unwrap(), None);

        assert!(soloist_key_write_to(&file.0, "not a key").is_err());
        soloist_key_write_to(&file.0, "key-123").unwrap();
        assert_eq!(
            soloist_key_read_to(&file.0).unwrap().as_deref(),
            Some("key-123")
        );

        clear_at(&file.0, "the Soloist API key").unwrap();
        assert_eq!(soloist_key_read_to(&file.0).unwrap(), None);
    }

    #[test]
    fn a_key_file_holding_something_that_is_not_a_key_is_refused() {
        let file = TempFile::new("stale-key.bin");
        // Refused either way: Windows cannot open plain bytes at all, and elsewhere the
        // bytes simply are not a key.
        std::fs::write(&file.0, "two words").unwrap();
        assert!(soloist_key_read_to(&file.0).is_err());
    }
}
