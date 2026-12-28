#!/usr/bin/env node
/**
 * Screenshots of the real screens, rendered in a browser with only the Tauri bridge stubbed.
 *
 *   node scripts/ui-shots.mjs [screen ...]
 *
 * Writes one PNG per screen at two window sizes into /downloads/ui-shots. It does not judge
 * anything: the point is that a person looks at the pixels after a change instead of reasoning
 * about them.
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const OUT = "/downloads/ui-shots";
const SIZES = [
  { width: 900, height: 640 },
  { width: 1280, height: 800 },
];
const SCREENS = ["now-playing", "library", "lyrics", "lyrics-empty", "lyrics-error", "app"];
const PORT = 5199;
const CHROME = process.env.CHROME_BIN ?? "google-chrome";

const BASE = [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  "--hide-scrollbars",
  // A still frame, not a frame caught mid-animation: the app already has a reduced-motion
  // mode, so ask for it instead of racing a 700ms transition with a timer.
  "--force-prefers-reduced-motion",
];

/** Run Chrome and hand back its stdout, so the page can be asked what state it is in. */
function run(args) {
  return new Promise((resolve) => {
    const child = spawn(CHROME, args, { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.on("exit", (code) => resolve({ code, out }));
    child.on("error", () => resolve({ code: -1, out: "" }));
  });
}

/**
 * Wait until the page says it has settled, then photograph it.
 *
 * A fixed timer used to decide this, and it photographed the shelf with one tape on it and an
 * unpainted wall: a half-rendered frame that looks exactly like a bug. The page now sets
 * data-settled once its geometry has stopped changing, and a shot that never settles is
 * reported as unsettled rather than saved as if it were the truth.
 */
async function shoot(screen, size) {
  const url = `http://localhost:${PORT}/index.html?screen=${screen}`;
  const file = path.join(OUT, `${screen}-${size.width}x${size.height}.png`);
  const window_ = `--window-size=${size.width},${size.height}`;
  let settled = false;
  let state = "";
  let budget = 60000;
  // Virtual time is spent fast, and 20s of it was not enough: the wall painted and the shelf
  // filled only after the budget ran out, so the shot held one tape on a bare wall and the
  // settle marker had nothing left to watch change. Give the page far more clock than it needs.
  for (const attempt of [60000, 120000]) {
    budget = attempt;
    const dom = await run([...BASE, `--virtual-time-budget=${budget}`, window_, "--dump-dom", url]);
    if (dom.out.includes('data-settled="true"')) {
      settled = true;
      const tapes = dom.out.match(/data-tapes="(\d+)"/)?.[1];
      const wall = dom.out.match(/data-wall-width="(\d+)"/)?.[1];
      state = tapes ? `  [${tapes} tapes, wall ${wall}px]` : "";
      break;
    }
  }
  const shot = await run([...BASE, `--virtual-time-budget=${budget}`, window_, `--screenshot=${file}`, url]);
  return { file, ok: shot.code === 0, settled, state };
}

/** Is something already answering on our port? */
async function serving() {
  try {
    // eslint-disable-next-line no-undef -- node's fetch and AbortSignal, not the browser's
    const res = await fetch(`http://localhost:${PORT}/index.html`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const requested = process.argv.slice(2);
  const screens = requested.length ? requested : SCREENS;
  await mkdir(OUT, { recursive: true });

  // A server left running from another checkout answers these URLs with that checkout's code,
  // and --strictPort fails silently underneath it, so every shot would be of the wrong build
  // while looking perfectly normal. Refuse to shoot rather than hand back someone else's pixels.
  if (await serving()) {
    console.error(`Port ${PORT} is already serving. Kill that server and run again: the shots would come from it, not from this checkout.`);
    process.exitCode = 1;
    return;
  }

  const server = spawn(
    "npx",
    ["vite", "--config", "scripts/ui-shots/vite.config.mjs", "--port", String(PORT), "--strictPort"],
    // Own process group, so the finally below stops vite itself and not just the npx wrapper.
    // A vite left behind keeps the port and quietly serves later shots from a stale build.
    { stdio: "ignore", detached: true },
  );
  try {
    let up = false;
    for (let waited = 0; waited < 30000 && !up; waited += 250) {
      await delay(250);
      up = await serving();
    }
    if (!up) throw new Error(`the screenshot server never answered on port ${PORT}`);
    const results = [];
    for (const screen of screens) {
      for (const size of SIZES) {
        const shot = await shoot(screen, size);
        results.push({ screen, ...size, ...shot });
        const note = shot.settled ? "" : "  [UNSETTLED: the page never reported that it stopped moving]";
        console.log(`${shot.ok ? "wrote" : "FAILED"} ${shot.file}${shot.state}${note}`);
      }
    }
    const failed = results.filter((entry) => !entry.ok || !entry.settled);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill(); }
  }
}

void main();
