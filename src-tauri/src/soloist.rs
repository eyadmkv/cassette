use std::path::{Path, PathBuf};

/// Resolve the Soloist executable without guessing installation locations.
/// A configured path takes precedence when it points to an existing file.
pub fn resolve_executable(
    configured_path: Option<&Path>,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    let fallback = app_data_dir.join("soloist").join("soloist.exe");
    let configured = configured_path.filter(|path| !path.as_os_str().is_empty());

    if let Some(path) = configured {
        if path.is_file() {
            return Ok(path.to_path_buf());
        }
    }

    if fallback.is_file() {
        return Ok(fallback);
    }

    let configured_label = configured
        .map(|path| path.display().to_string())
        .unwrap_or_else(|| "(not configured in Cassette settings)".to_string());

    Err(format!(
        "Soloist executable was not found. Checked the Cassette settings path: {configured_label}; and the app-data path: {}.",
        fallback.display()
    ))
}


/// Read the optional executable override saved in Cassette's native settings.
/// This setting contains a path only, so it does not need credential encryption.
pub fn read_configured_executable_path(
    app: &tauri::AppHandle,
) -> Result<Option<PathBuf>, String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    let file = dir.join("soloist-executable-path.txt");
    match std::fs::read_to_string(file) {
        Ok(value) => {
            let value = value.trim();
            if value.is_empty() {
                Ok(None)
            } else {
                Ok(Some(PathBuf::from(value)))
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!(
            "Cassette could not read the Soloist executable setting: {error}"
        )),
    }
}

/// Save or clear the optional executable override used by the resolver.
pub fn save_configured_executable_path(
    app: &tauri::AppHandle,
    value: Option<&str>,
) -> Result<(), String> {
    use tauri::Manager;

    let dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("Cassette could not locate its settings folder: {error}"))?;
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Cassette could not create its settings folder: {error}"))?;
    let file = dir.join("soloist-executable-path.txt");

    match value.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => std::fs::write(file, value).map_err(|error| {
            format!("Cassette could not save the Soloist executable setting: {error}")
        }),
        None => match std::fs::remove_file(file) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!(
                "Cassette could not clear the Soloist executable setting: {error}"
            )),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_dir() -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "cassette-soloist-path-test-{}-{nonce}",
            std::process::id()
        ))
    }

    #[test]
    fn configured_executable_has_priority() {
        let root = test_dir();
        let configured = root.join("custom").join("soloist.exe");
        let fallback = root.join("app-data").join("soloist").join("soloist.exe");
        fs::create_dir_all(configured.parent().unwrap()).unwrap();
        fs::create_dir_all(fallback.parent().unwrap()).unwrap();
        fs::write(&configured, []).unwrap();
        fs::write(&fallback, []).unwrap();

        assert_eq!(
            resolve_executable(Some(&configured), &root.join("app-data")).unwrap(),
            configured
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn app_data_executable_is_used_when_no_setting_exists() {
        let root = test_dir();
        let fallback = root.join("soloist").join("soloist.exe");
        fs::create_dir_all(fallback.parent().unwrap()).unwrap();
        fs::write(&fallback, []).unwrap();

        assert_eq!(resolve_executable(None, &root).unwrap(), fallback);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn missing_executable_error_names_both_candidates() {
        let root = test_dir();
        let configured = root.join("custom-soloist.exe");
        let fallback = root.join("soloist").join("soloist.exe");
        let error = resolve_executable(Some(&configured), &root).unwrap_err();

        assert!(error.contains(&configured.display().to_string()));
        assert!(error.contains(&fallback.display().to_string()));
    }
}
