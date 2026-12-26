//! Credential storage for the Spotify refresh token.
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

use std::path::PathBuf;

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
    let path = credential_file(app)?;
    let bytes = platform::seal(secret.as_bytes())?;
    std::fs::write(&path, bytes)
        .map_err(|e| format!("Cassette could not save your Spotify session: {e}"))
}

pub fn read(app: &tauri::AppHandle) -> Result<Option<String>, String> {
    let path = credential_file(app)?;
    let bytes = match std::fs::read(&path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Cassette could not read your Spotify session: {e}")),
    };
    if bytes.is_empty() {
        return Ok(None);
    }
    let plain = platform::open(&bytes)?;
    String::from_utf8(plain)
        .map(Some)
        .map_err(|_| "The stored Spotify session is damaged. Reconnect in Settings.".to_string())
}

pub fn clear(app: &tauri::AppHandle) -> Result<(), String> {
    let path = credential_file(app)?;
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Cassette could not clear your Spotify session: {e}")),
    }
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
        let out = unsafe { std::slice::from_raw_parts(blob.pb_data, blob.cb_data as usize).to_vec() };
        // SAFETY: the buffer came from the API and is freed exactly once here.
        unsafe {
            LocalFree(blob.pb_data as *mut c_void);
        }
        out
    }

    pub fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = DataBlob {
            cb_data: plain.len() as u32,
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
        let _ = &mut input;
        if ok == 0 {
            return Err("Windows could not encrypt the Spotify session for this user.".to_string());
        }
        Ok(take(&output))
    }

    pub fn open(cipher: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = DataBlob {
            cb_data: cipher.len() as u32,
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
        let _ = &mut input;
        if ok == 0 {
            return Err(
                "The saved Spotify session can no longer be read on this Windows account. Reconnect in Settings."
                    .to_string(),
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
