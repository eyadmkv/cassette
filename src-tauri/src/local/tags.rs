//! Reading a file's tags with lofty, and pulling its cover out of it.
//!
//! Nothing here decides anything: it answers what the file says, and the caller decides what to do
//! when the file says nothing or cannot be read at all.

use std::path::Path;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::prelude::{Accessor, ItemKey};
use lofty::probe::Probe;
use lofty::tag::Tag;

use super::pure::TagFields;

/// A picture found inside a file, ready to be written to the artwork cache.
pub struct Cover {
    pub data: Vec<u8>,
    pub extension: &'static str,
}

/// What a file says about itself.
pub struct ReadTags {
    pub fields: TagFields,
    pub duration_ms: u64,
    pub cover: Option<Cover>,
}

/// The extension a cached cover is written with, from the picture's own type.
fn extension_for(mime: Option<&lofty::picture::MimeType>) -> &'static str {
    match mime {
        Some(lofty::picture::MimeType::Png) => "png",
        Some(lofty::picture::MimeType::Gif) => "gif",
        Some(lofty::picture::MimeType::Bmp) => "bmp",
        Some(lofty::picture::MimeType::Tiff) => "tiff",
        // A cover with no type is a JPEG in every library this has met, and a wrong extension on
        // an image still renders: what matters is that the bytes are there.
        _ => "jpg",
    }
}

/// Read one file. The error is a sentence for the person, because it is shown next to the path.
pub fn read(path: &Path) -> Result<ReadTags, String> {
    let tagged = Probe::open(path)
        .map_err(|error| format!("could not open the file: {error}"))?
        .read()
        .map_err(|error| format!("could not read the audio: {error}"))?;

    let duration_ms = tagged.properties().duration().as_millis() as u64;
    let tag: Option<&Tag> = tagged.primary_tag().or_else(|| tagged.first_tag());

    let text = |key: ItemKey| -> Option<String> {
        tag.and_then(|tag| tag.get_string(key)).map(str::to_string)
    };
    let number = |key: ItemKey| -> Option<u32> {
        tag.and_then(|tag| tag.get_string(key))
            .and_then(|value| value.trim().split('/').next().map(str::to_string))
            .and_then(|value| value.trim().parse::<u32>().ok())
    };

    let fields = TagFields {
        title: tag
            .and_then(|tag| tag.title())
            .map(|value| value.to_string()),
        artist: tag
            .and_then(|tag| tag.artist())
            .map(|value| value.to_string()),
        album_artist: text(ItemKey::AlbumArtist),
        album: tag
            .and_then(|tag| tag.album())
            .map(|value| value.to_string()),
        track: tag
            .and_then(|tag| tag.track())
            .or_else(|| number(ItemKey::TrackNumber)),
        disc: tag
            .and_then(|tag| tag.disk())
            .or_else(|| number(ItemKey::DiscNumber)),
        // The year is part of the date in every current tag format, and `date()` reads
        // RecordingDate and the older Year key both.
        year: tag
            .and_then(|tag| tag.date())
            .map(|date| u32::from(date.year)),
    };

    let cover = tag
        .and_then(|tag| tag.pictures().first())
        .filter(|picture| !picture.data().is_empty())
        .map(|picture| Cover {
            data: picture.data().to_vec(),
            extension: extension_for(picture.mime_type()),
        });

    Ok(ReadTags {
        fields,
        duration_ms,
        cover,
    })
}
