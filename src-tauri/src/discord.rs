//! Discord Rich Presence over Discord's local IPC socket.
//!
//! Discord only exposes the socket while its desktop client is running, so a
//! missing socket is a normal state rather than an error: the worker waits and
//! tries again, and nothing about playback depends on it.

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

trait ReadWrite: Read + Write {}
impl<T: Read + Write> ReadWrite for T {}

type Stream = Box<dyn ReadWrite>;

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
                    let _ = write_frame(stream, OP_FRAME, &clear_payload());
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
                write_frame(&mut stream, OP_HANDSHAKE, &handshake_payload()).ok()?;
                Some(stream)
            });
            if connection.is_none() {
                // Discord is not running, or not listening yet. That is normal.
                thread::sleep(RECONNECT_DELAY);
                continue;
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
        match write_frame(stream, OP_FRAME, &payload) {
            Ok(()) => {
                sent = Some(current);
                next_allowed = Instant::now() + MIN_UPDATE_GAP;
            }
            Err(_) => {
                // Discord went away. Drop the socket and try again later.
                connection = None;
                sent = None;
                thread::sleep(RECONNECT_DELAY);
            }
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

fn write_frame(stream: &mut Stream, opcode: u32, payload: &serde_json::Value) -> Result<(), ()> {
    let body = payload.to_string();
    let mut frame = Vec::with_capacity(8 + body.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(body.as_bytes());
    stream.write_all(&frame).map_err(|_| ())?;
    stream.flush().map_err(|_| ())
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
            return Some(Box::new(file));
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
            return Some(Box::new(stream));
        }
    }
    None
}
