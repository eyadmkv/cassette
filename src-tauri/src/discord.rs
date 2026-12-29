//! Discord Rich Presence over Discord's local IPC socket.
//!
//! Discord only exposes the socket while its desktop client is running, so a
//! missing socket is a normal state rather than an error: the worker waits and
//! tries again, and nothing about playback depends on it.
//!
//! Discord answers every frame it is sent. Those answers are read and thrown away
//! by a thread of their own: left in the pipe they fill it, and a full pipe stops
//! Discord writing, then stops it reading, and then blocks our own write for good.

use std::io::{Read, Write};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

/// Cassette's Discord application ID. Public, not a secret, and the one line to
/// change when the real application is created.
pub const APPLICATION_ID: &str = "1586684875077984372";

/// Discord allows a handful of presence updates per twenty seconds. One every
/// fifteen seconds is inside that and still feels immediate on a track change.
const MIN_UPDATE_GAP: Duration = Duration::from_secs(15);

/// How long to wait before trying a closed socket again.
const RECONNECT_DELAY: Duration = Duration::from_secs(5);

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;

/// A frame is an opcode and a length, four little-endian bytes each.
const HEADER_LEN: usize = 8;

/// The largest reply that will be read. Discord's replies are a few hundred bytes;
/// anything past this is not Discord, and the reader stops rather than allocate for it.
const MAX_REPLY_LEN: u32 = 64 * 1024;

trait ReadWrite: Read + Write {}
impl<T: Read + Write> ReadWrite for T {}

/// One open socket to Discord, split in two: the half the worker writes to, and the
/// half a reader thread drains so the pipe never fills.
struct Stream {
    writer: Box<dyn Write + Send>,
    reader: Option<Box<dyn Read + Send>>,
}

impl Stream {
    fn new<R, W>(reader: R, writer: W) -> Self
    where
        R: Read + Send + 'static,
        W: Write + Send + 'static,
    {
        Self {
            writer: Box::new(writer),
            reader: Some(Box::new(reader)),
        }
    }

    /// The reading half, handed out once, to the thread that drains it.
    fn take_reader(&mut self) -> Option<Box<dyn Read + Send>> {
        self.reader.take()
    }
}

enum Message {
    Set(serde_json::Value),
    Clear,
    Stop,
}

/// Owns the worker thread. The frontend decides what should be showing; this
/// only carries it to Discord.
#[derive(Default)]
pub struct Presence {
    sender: Mutex<Option<Sender<Message>>>,
}

impl Presence {
    pub fn set(&self, activity: Option<serde_json::Value>) {
        let message = match activity {
            Some(activity) => Message::Set(activity),
            None => Message::Clear,
        };
        self.send(message);
    }

    pub fn stop(&self) {
        self.send(Message::Stop);
    }

    fn send(&self, message: Message) {
        let mut slot = match self.sender.lock() {
            Ok(slot) => slot,
            Err(error) => error.into_inner(),
        };
        if slot.is_none() {
            let (sender, receiver) = channel();
            thread::spawn(move || run(receiver));
            *slot = Some(sender);
        }
        if let Some(sender) = slot.as_ref() {
            let _ = sender.send(message);
        }
    }
}

/// Whether the worker should keep going after waiting out the reconnect delay.
enum AfterWait {
    Go,
    Stop,
}

/// Wait before trying a closed socket again, and stay answerable while waiting.
///
/// A plain `thread::sleep` here held a quit for up to five seconds while Discord was
/// closed, which is the one moment a person is most likely to be quitting. Anything
/// that arrives during the wait is taken as if the poll had just returned it.
fn wait_before_retry(
    receiver: &Receiver<Message>,
    desired: &mut Option<serde_json::Value>,
) -> AfterWait {
    match receiver.recv_timeout(RECONNECT_DELAY) {
        Ok(Message::Set(activity)) => {
            *desired = Some(activity);
            AfterWait::Go
        }
        Ok(Message::Clear) => {
            *desired = None;
            AfterWait::Go
        }
        Ok(Message::Stop) | Err(RecvTimeoutError::Disconnected) => AfterWait::Stop,
        Err(RecvTimeoutError::Timeout) => AfterWait::Go,
    }
}

fn run(receiver: Receiver<Message>) {
    let mut desired: Option<serde_json::Value> = None;
    let mut sent: Option<Option<serde_json::Value>> = None;
    let mut next_allowed = Instant::now();
    let mut connection: Option<Stream> = None;

    loop {
        match receiver.recv_timeout(Duration::from_millis(500)) {
            Ok(Message::Set(activity)) => desired = Some(activity),
            Ok(Message::Clear) => desired = None,
            Ok(Message::Stop) | Err(RecvTimeoutError::Disconnected) => {
                if let Some(stream) = connection.as_mut() {
                    let _ = write_frame(&mut stream.writer, OP_FRAME, &clear_payload());
                }
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
        }

        let current = desired.clone();
        if sent.as_ref() == Some(&current) || Instant::now() < next_allowed {
            continue;
        }

        if connection.is_none() {
            connection = connect().and_then(|mut stream| {
                write_frame(&mut stream.writer, OP_HANDSHAKE, &handshake_payload()).ok()?;
                Some(stream)
            });
            match connection.as_mut() {
                Some(stream) => {
                    if let Some(reader) = stream.take_reader() {
                        thread::spawn(move || drain_replies(reader));
                    }
                }
                None => {
                    // Discord is not running, or not listening yet. That is normal.
                    if matches!(wait_before_retry(&receiver, &mut desired), AfterWait::Stop) {
                        return;
                    }
                    continue;
                }
            }
        }

        let payload = match &current {
            Some(activity) => activity_payload(activity),
            None => clear_payload(),
        };
        let stream = match connection.as_mut() {
            Some(stream) => stream,
            None => continue,
        };
        match write_frame(&mut stream.writer, OP_FRAME, &payload) {
            Ok(()) => {
                sent = Some(current);
                next_allowed = Instant::now() + MIN_UPDATE_GAP;
            }
            Err(_) => {
                // Discord went away. Drop the socket and try again later.
                connection = None;
                sent = None;
                if matches!(wait_before_retry(&receiver, &mut desired), AfterWait::Stop) {
                    return;
                }
            }
        }
    }
}

/// Read and throw away Discord's replies until the socket closes.
///
/// The payloads carry nothing this app needs; what matters is that they leave the
/// pipe. A read that fails or ends means Discord is gone, so the thread ends with it.
fn drain_replies<R: Read>(mut reader: R) {
    loop {
        let mut header = [0u8; HEADER_LEN];
        if reader.read_exact(&mut header).is_err() {
            return;
        }
        let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]);
        if len > MAX_REPLY_LEN {
            return;
        }
        let mut body = vec![0u8; len as usize];
        if reader.read_exact(&mut body).is_err() {
            return;
        }
    }
}

fn handshake_payload() -> serde_json::Value {
    serde_json::json!({ "v": 1, "client_id": APPLICATION_ID })
}

fn clear_payload() -> serde_json::Value {
    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": serde_json::Value::Null },
        "nonce": nonce(),
    })
}

fn activity_payload(activity: &serde_json::Value) -> serde_json::Value {
    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": activity },
        "nonce": nonce(),
    })
}

fn nonce() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    format!("cassette-{now}")
}

fn write_frame<W: Write + ?Sized>(
    writer: &mut W,
    opcode: u32,
    payload: &serde_json::Value,
) -> Result<(), ()> {
    let body = payload.to_string();
    let length = u32::try_from(body.len()).map_err(|_| ())?;
    let mut frame = Vec::with_capacity(HEADER_LEN + body.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&length.to_le_bytes());
    frame.extend_from_slice(body.as_bytes());
    writer.write_all(&frame).map_err(|_| ())?;
    writer.flush().map_err(|_| ())
}

#[cfg(windows)]
fn connect() -> Option<Stream> {
    for index in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{index}");
        let opened = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path);
        if let Ok(file) = opened {
            // The reader needs its own handle on the same pipe: a `File` cannot be
            // read and written from two threads at once.
            let reader = file.try_clone().ok()?;
            return Some(Stream::new(reader, file));
        }
    }
    None
}

#[cfg(not(windows))]
fn connect() -> Option<Stream> {
    use std::os::unix::net::UnixStream;

    let base = std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/tmp".to_string());
    for index in 0..10 {
        let path = format!("{base}/discord-ipc-{index}");
        if let Ok(stream) = UnixStream::connect(path) {
            let reader = stream.try_clone().ok()?;
            return Some(Stream::new(reader, stream));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bytes a frame should be, written out by hand.
    fn frame_bytes(opcode: u32, body: &str) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&opcode.to_le_bytes());
        bytes.extend_from_slice(&(body.len() as u32).to_le_bytes());
        bytes.extend_from_slice(body.as_bytes());
        bytes
    }

    #[test]
    fn a_frame_is_an_opcode_a_length_and_the_body() {
        let payload = serde_json::json!({ "cmd": "x" });
        let mut written = Vec::new();
        write_frame(&mut written, OP_FRAME, &payload).unwrap();

        assert_eq!(written, frame_bytes(OP_FRAME, &payload.to_string()));
        // The length counts the body alone, not the header.
        assert_eq!(
            &written[4..8],
            &((written.len() - HEADER_LEN) as u32).to_le_bytes()
        );
    }

    #[test]
    fn the_handshake_names_the_application() {
        let payload = handshake_payload();
        assert_eq!(payload["v"], 1);
        assert_eq!(payload["client_id"], APPLICATION_ID);
    }

    #[test]
    fn an_activity_goes_under_args_with_the_process_id_and_a_nonce() {
        let activity = serde_json::json!({ "details": "A track" });
        let payload = activity_payload(&activity);

        assert_eq!(payload["cmd"], "SET_ACTIVITY");
        assert_eq!(payload["args"]["pid"], std::process::id());
        assert_eq!(payload["args"]["activity"], activity);
        let nonce = payload["nonce"].as_str().unwrap();
        assert!(nonce.starts_with("cassette-"), "nonce was {nonce}");
        assert!(
            nonce["cassette-".len()..]
                .chars()
                .all(|character| character.is_ascii_digit()),
            "nonce was {nonce}"
        );
    }

    #[test]
    fn clearing_sends_a_null_activity() {
        let payload = clear_payload();
        assert_eq!(payload["cmd"], "SET_ACTIVITY");
        assert!(payload["args"]["activity"].is_null());
        assert_eq!(payload["args"]["pid"], std::process::id());
    }

    #[test]
    fn every_nonce_is_its_own() {
        let first = nonce();
        thread::sleep(Duration::from_millis(2));
        assert_ne!(first, nonce());
    }

    #[test]
    fn replies_are_read_to_the_end_and_thrown_away() {
        let mut input = Vec::new();
        input.extend_from_slice(&frame_bytes(OP_FRAME, r#"{"cmd":"DISPATCH"}"#));
        input.extend_from_slice(&frame_bytes(OP_FRAME, "{}"));
        let mut cursor = std::io::Cursor::new(input.clone());

        drain_replies(&mut cursor);

        assert_eq!(cursor.position() as usize, input.len());
    }

    #[test]
    fn a_reply_with_no_body_is_still_read() {
        let input = frame_bytes(OP_FRAME, "");
        let mut cursor = std::io::Cursor::new(input.clone());

        drain_replies(&mut cursor);

        assert_eq!(cursor.position() as usize, input.len());
    }

    #[test]
    fn a_truncated_reply_ends_the_reader_without_panicking() {
        let mut input = frame_bytes(OP_FRAME, "0123456789");
        input.truncate(input.len() - 4);
        let mut cursor = std::io::Cursor::new(input);

        drain_replies(&mut cursor);
    }

    #[test]
    fn an_absurd_length_ends_the_reader_instead_of_allocating_for_it() {
        let mut input = Vec::new();
        input.extend_from_slice(&OP_FRAME.to_le_bytes());
        input.extend_from_slice(&(MAX_REPLY_LEN + 1).to_le_bytes());
        let mut cursor = std::io::Cursor::new(input);

        drain_replies(&mut cursor);
    }

    #[test]
    fn the_reading_half_is_handed_out_once() {
        let mut stream = Stream::new(std::io::empty(), Vec::new());
        assert!(stream.take_reader().is_some());
        assert!(stream.take_reader().is_none());
    }

    #[test]
    fn a_stop_is_heard_during_the_reconnect_wait() {
        let (sender, receiver) = channel();
        sender.send(Message::Stop).unwrap();
        let mut desired = None;

        assert!(matches!(
            wait_before_retry(&receiver, &mut desired),
            AfterWait::Stop
        ));
    }

    #[test]
    fn a_dropped_sender_stops_the_worker_too() {
        let (sender, receiver) = channel::<Message>();
        drop(sender);
        let mut desired = None;

        assert!(matches!(
            wait_before_retry(&receiver, &mut desired),
            AfterWait::Stop
        ));
    }

    #[test]
    fn what_arrives_during_the_wait_is_kept_for_the_next_pass() {
        let (sender, receiver) = channel();
        sender
            .send(Message::Set(serde_json::json!({ "details": "x" })))
            .unwrap();
        let mut desired = None;

        assert!(matches!(
            wait_before_retry(&receiver, &mut desired),
            AfterWait::Go
        ));
        assert_eq!(desired, Some(serde_json::json!({ "details": "x" })));
    }
}
