//! The two files a scan keeps between runs: the index of what it read, and the manifest of what it
//! has already read. Both are plain JSON, and a file that cannot be read is treated as absent
//! rather than as a reason to stop: a corrupt index costs a full re-read, not the library.

use std::fs;
use std::path::Path;

use serde::de::DeserializeOwned;
use serde::Serialize;

/// Read a JSON file, or `None` when it is missing, empty or unreadable.
pub fn load<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

/// Write a JSON file through a temporary one, so a scan that is interrupted cannot leave a
/// half-written index that the next launch would then have to treat as corrupt.
pub fn save<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("could not make {}: {error}", parent.display()))?;
    }
    let text = serde_json::to_string(value)
        .map_err(|error| format!("could not write {}: {error}", path.display()))?;
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, text)
        .map_err(|error| format!("could not write {}: {error}", temporary.display()))?;
    fs::rename(&temporary, path)
        .map_err(|error| format!("could not replace {}: {error}", path.display()))
}
