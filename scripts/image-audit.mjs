#!/usr/bin/env node
/**
 * What every picture on every screen actually is: the box it is drawn in, the box it needs at
 * 2x, and the file it asked for.
 *
 *   node scripts/image-audit.mjs [screen ...]
 *
 * The point is to settle an argument about artwork sizes with a number instead of an opinion:
 * "this surface asks for the 640" is a claim, and the drawn box beside it is the evidence. The
 * shot fixtures carry one file per cover rather than Spotify's ladder, so `asked` names the file
 * this screen requested and `natural` is that file's own size; which variant the real catalogue
 * would send is read from the code path, against the `needs at 2x` column.
 */
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const PORT = 5199;
const DEBUG_PORT = 9333;
const CHROME = process.env.CHROME_BIN ?? "google-chrome";
const SIZES = [{ width: 1440, height: 790 }, { width: 900, height: 640 }];
const DEFAULT_SCREENS = [
  "library",
  "playlists",
  "liked",
  "album-page",
  "artist-page",
  "library-artists",
  "launch-search",
  "mini-tray",
  "now-playing",
];
const BASE = [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--hide-scrollbars",
  "--force-prefers-reduced-motion",
  `--remote-debugging-port=${DEBUG_PORT}`,
];

/** Every picture the page is showing, with the box it occupies and the file behind it. */
const COLLECT = `(() => {
  const rows = [];
  for (const img of document.images) {
    const box = img.getBoundingClientRect();
    rows.push({
      surface: (img.className || "(no class)").toString().trim(),
      drawn: [Math.round(box.width), Math.round(box.height)],
      natural: img.naturalWidth || null,
      asked: (img.currentSrc || img.src || "").split("/").pop(),
    });
  }
  for (const el of document.querySelectorAll("image")) {
    const box = el.getBoundingClientRect();
    rows.push({
      surface: "svg image",
      drawn: [Math.round(box.width), Math.round(box.height)],
      natural: null,
      asked: (el.getAttribute("href") || "").split("/").pop(),
    });
  }
  return JSON.stringify({ rows, dpr: window.devicePixelRatio });
})()`;

async function serving() {
  try {
    // eslint-disable-next-line no-undef -- node's fetch, not the browser's
    const res = await fetch(`http://localhost:${PORT}/index.html`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function devtools() {
  const chrome = spawn(CHROME, [...BASE, "about:blank"], { stdio: "ignore", detached: true });
  let wsUrl = null;
  for (let tries = 0; tries < 60 && !wsUrl; tries += 1) {
    await delay(250);
    try {
      // eslint-disable-next-line no-undef -- node's fetch, not the browser's
      const res = await fetch(`http://localhost:${DEBUG_PORT}/json/version`, { signal: AbortSignal.timeout(1000) });
      wsUrl = (await res.json()).webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) throw new Error(`the browser never opened its devtools port ${DEBUG_PORT}`);
  // eslint-disable-next-line no-undef -- node's WebSocket, not the browser's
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
      const id = (next += 1);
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

/** One screen at one pinned size, asked what it is showing once it has settled. */
async function audit(client, screen, size) {
  const created = await client.send("Target.createTarget", { url: "about:blank" });
  const attached = await client.send("Target.attachToTarget", { targetId: created.result.targetId, flatten: true });
  const session = attached.result.sessionId;
  try {
    await client.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false }, session);
    await client.send("Page.enable", {}, session);
    await client.send("Page.navigate", { url: `http://localhost:${PORT}/index.html?screen=${screen}` }, session);
    const evaluate = async (expression) =>
      (await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session)).result?.result?.value;
    let mounted = false;
    for (let tries = 0; tries < 80 && !mounted; tries += 1) {
      mounted = Boolean(await evaluate("Boolean(window.__settle)"));
      if (!mounted) await delay(250);
    }
    if (!mounted) return { screen, size, rows: [], note: "the page never mounted" };
    let settled = false;
    for (let tries = 0; tries < 80 && !settled; tries += 1) {
      settled = Boolean(await evaluate("window.__settle && window.__settle()"));
      if (!settled) await delay(250);
    }
    await delay(300);
    const data = JSON.parse(await evaluate(COLLECT));
    return { screen, size, rows: data.rows };
  } finally {
    await client.send("Target.closeTarget", { targetId: created.result.targetId });
  }
}

const pad = (value, width) => String(value).padEnd(width);

async function main() {
  const screens = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_SCREENS;
  if (await serving()) {
    console.error(`Port ${PORT} is already serving. Kill that server first: the numbers would come from it, not from this checkout.`);
    process.exitCode = 1;
    return;
  }
  const server = spawn(
    "npx",
    ["vite", "--config", "scripts/ui-shots/vite.config.mjs", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", detached: true },
  );
  let client = null;
  try {
    let up = false;
    for (let waited = 0; waited < 30000 && !up; waited += 250) {
      await delay(250);
      up = await serving();
    }
    if (!up) throw new Error(`the audit server never answered on port ${PORT}`);
    client = await devtools();

    console.log(`${pad("screen", 16)}${pad("size", 10)}${pad("surface", 20)}${pad("drawn", 12)}${pad("needs 2x", 10)}asked`);
    console.log("-".repeat(96));
    let pictures = 0;
    for (const screen of screens) {
      for (const size of SIZES) {
        const answer = await audit(client, screen, size);
        const label = `${size.width}x${size.height}`;
        if (!answer.rows.length) {
          console.log(`${pad(screen, 16)}${pad(label, 10)}${pad(answer.note ?? "no pictures", 20)}`);
          continue;
        }
        for (const row of answer.rows) {
          pictures += 1;
          const drawn = `${row.drawn[0]}x${row.drawn[1]}`;
          const needs = `${Math.max(row.drawn[0], row.drawn[1]) * 2}`;
          const natural = row.natural ? ` (${row.natural}px)` : "";
          console.log(`${pad(screen, 16)}${pad(label, 10)}${pad(row.surface, 20)}${pad(drawn, 12)}${pad(needs, 10)}${row.asked}${natural}`);
        }
      }
    }
    console.log("-".repeat(96));
    console.log(`${pictures} pictures measured. \`needs 2x\` is the width a variant must have to fill the box on a 2x display.`);
  } finally {
    client?.close();
    try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill(); }
  }
}

void main();
