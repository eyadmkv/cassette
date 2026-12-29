#!/usr/bin/env node
/* eslint-disable no-undef -- node's fetch, AbortSignal, WebSocket and Buffer, not the browser's. */
/**
 * Frames of the tape, at the moments that are worth looking at.
 *
 *   node scripts/ui-shots/tape-frames.mjs --out /downloads/tape-frames [--port 5203]
 *
 * A still cannot show motion, so this drives the deck through a scripted run and writes the
 * frames: the reels at four positions along a side, in both rooms, and a skip caught frame by
 * frame as it winds instead of cutting.
 *
 * The deck is the real one: the real Cassette, the real transport, the real stylesheets. Only
 * the session is a stub, and it is driven through `window.__deckPlayback`, which moves the tape
 * the way the engine would. Nothing here is part of the app.
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const OUT = arg("out", "/downloads/tape-frames");
const PORT = Number(arg("port", "0")) || 5205;
const SERVE = !args.includes("--no-serve");
const DEBUG_PORT = 9405;
const CHROME = process.env.CHROME_BIN ?? "google-chrome";

const LOW_TIDE = {
  id: "spotify:track:low-tide",
  title: "Low Tide",
  artist: "Marina Fell",
  album: "Low Tide",
  albumId: "spotify:album:low-tide",
  artworkUrl: "./fixtures/cover-1.jpg",
  durationMs: 240_000,
};
const BLUE_HOUR = {
  id: "spotify:track:blue-hour",
  title: "Blue Hour",
  artist: "Hana Sato",
  album: "Blue Hour",
  albumId: "spotify:album:blue-hour",
  artworkUrl: "./fixtures/cover-17.jpg",
  durationMs: 232_000,
};

const BASE = [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--hide-scrollbars",
  `--remote-debugging-port=${DEBUG_PORT}`,
];

async function devtools() {
  const chrome = spawn(CHROME, [...BASE, "about:blank"], { stdio: "ignore", detached: true });
  let wsUrl = null;
  for (let tries = 0; tries < 60 && !wsUrl; tries += 1) {
    await delay(250);
    try {
      const res = await fetch(`http://localhost:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(1000) });
      wsUrl = (await res.json()).webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) throw new Error(`the browser never opened its devtools port ${DEBUG_PORT}`);
  const socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let next = 0;
  const waiting = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
      const id = ++next;
      waiting.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    send,
    close: () => {
      socket.close();
      try { process.kill(-chrome.pid, "SIGKILL"); } catch { chrome.kill("SIGKILL"); }
    },
  };
}

let client;
let session;
let vite;
const written = [];

const evaluate = async (expression) => {
  const answer = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
  if (answer.result?.exceptionDetails) {
    const detail = answer.result.exceptionDetails;
    throw new Error(detail.exception?.description ?? detail.text ?? "the page threw");
  }
  return answer.result?.result?.value;
};

/** The hubs' angles, read off the object itself: this is the tape's state, not a guess at it. */
const hubAngles = () => evaluate(`Array.from(document.querySelectorAll('.hub')).map((hub) => hub.getAttribute('transform'))`);

const shoot = async (name, note) => {
  const shot = await client.send("Page.captureScreenshot", { format: "png" }, session);
  const file = path.join(OUT, `${name}.png`);
  await writeFile(file, Buffer.from(shot.result.data, "base64"));
  const read = await evaluate(`(() => {
    const bar = document.querySelector('.timeline input');
    const title = document.querySelector('.label-text strong');
    return { title: title?.textContent ?? null, position: bar ? Number(bar.value) : null };
  })()`);
  const angles = await hubAngles();
  written.push({ name, note, angles, ...read });
  console.log(`${name}  ${note}  hubs ${angles.join(" ")}`);
};

const play = (patch) =>
  evaluate(`window.__deckPlayback(${JSON.stringify({
    ...patch,
    positionAnchor: { positionMs: patch.positionMs ?? 0, atMs: Date.now(), speed: patch.playing === false ? 0 : 1 },
  })})`);

const setTheme = (theme) => evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);

/** A press on Next, driven the way a person drives it: the key itself, then the stub answers. */
const pressNext = async (to) => {
  await evaluate(`document.querySelector('[aria-label="Next track"]')?.click()`);
  await play({ track: to, positionMs: 0, durationMs: to.durationMs });
};

async function run() {
  await mkdir(OUT, { recursive: true });
  if (SERVE) {
    vite = spawn("npx", ["vite", "--config", "scripts/ui-shots/vite.config.mjs", "--port", String(PORT), "--strictPort", "--bypass-lock"], { stdio: "ignore", detached: true });
  }
  let up = !SERVE;
  for (let tries = 0; tries < 120 && !up; tries += 1) {
    await delay(250);
    try {
      const res = await fetch(`http://localhost:${PORT}/index.html`, { signal: AbortSignal.timeout(1000) });
      up = res.ok;
    } catch {
      /* not up yet */
    }
  }
  if (!up) throw new Error(`vite never answered on ${PORT}`);

  client = await devtools();
  const created = await client.send("Target.createTarget", { url: "about:blank" });
  const attached = await client.send("Target.attachToTarget", { targetId: created.result.targetId, flatten: true });
  session = attached.result.sessionId;
  await client.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 790, deviceScaleFactor: 1, mobile: false }, session);
  await client.send("Page.enable", {}, session);
  await client.send("Runtime.enable", {}, session);
  await client.send("Page.navigate", { url: `http://localhost:${PORT}/index.html?screen=launch-deck-a&track=a` }, session);

  let ready = false;
  for (let tries = 0; tries < 120 && !ready; tries += 1) {
    ready = Boolean(await evaluate("Boolean(window.__settle && window.__deckPlayback)"));
    if (!ready) await delay(250);
  }
  if (!ready) throw new Error("the deck page never came up with its playback bridge");

  // 1. The reels along a side, in both rooms. Paused, so the frame is the position and nothing else.
  for (const theme of ["light", "dark"]) {
    await setTheme(theme);
    for (const [label, share] of [["start", 0], ["quarter", 0.25], ["half", 0.5], ["near-end", 0.92]]) {
      await play({ track: LOW_TIDE, playing: false, positionMs: Math.round(LOW_TIDE.durationMs * share), durationMs: LOW_TIDE.durationMs });
      await delay(250);
      await shoot(`reels-${theme}-${label}`, `${theme}: ${label} of the side (${Math.round(share * 100)}%)`);
    }
  }
  await setTheme("light");

  // 2. A skip, frame by frame: the press lands, then the tape winds to the new record.
  //
  // The frames are taken on a clock this script owns rather than on the wall clock: a screenshot
  // is a round trip of a hundred milliseconds or more, which is a quarter of the wind, so timing
  // from here would photograph the wrong moment every time. The deck asks Date.now for the
  // position and for the wind, so pinning it pins the frame.
  await play({ track: LOW_TIDE, playing: true, positionMs: 0, durationMs: LOW_TIDE.durationMs });
  await delay(300);
  // Warm the covers first: the label waits for the cover's palette before it swaps, and a cold
  // sample would put the old title on the frames that are meant to show the new record.
  await pressNext(BLUE_HOUR);
  await delay(900);
  await pressNext(LOW_TIDE);
  await delay(900);
  await play({ track: LOW_TIDE, playing: true, positionMs: 0, durationMs: LOW_TIDE.durationMs });
  await delay(300);
  const base = await evaluate(`(() => {
    const real = Date.now.bind(Date);
    window.__clock = { now: real(), fake: false };
    Date.now = () => (window.__clock.fake ? window.__clock.now : real());
    return window.__clock.now;
  })()`);
  await evaluate(`(() => { window.__clock.fake = true; return true; })()`);
  await pressNext(BLUE_HOUR);
  // The label cross-fades on real time while the tape winds on the pinned clock, so let the label
  // finish before the first frame: otherwise every still shows two titles on top of each other.
  await delay(700);
  const offsets = Array.from({ length: 16 }, (_, index) => index * 30);
  for (const at of offsets) {
    await evaluate(`new Promise((done) => { window.__clock.now = ${base} + ${at}; requestAnimationFrame(() => requestAnimationFrame(() => done(true))); })`);
    await shoot(`skip-${String(at).padStart(3, "0")}ms`, `a skip, ${at}ms after the press`);
  }
  await evaluate(`(() => { window.__clock.fake = false; return true; })()`);

  await writeFile(path.join(OUT, "frames.json"), JSON.stringify(written, null, 2));
  console.log(`${written.length} frames`);
}

try {
  await run();
} finally {
  client?.close();
  if (vite) {
    try { process.kill(-vite.pid, "SIGKILL"); } catch { vite.kill("SIGKILL"); }
  }
}
process.exit(0);
