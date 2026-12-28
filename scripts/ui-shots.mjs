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
/**
 * What each shelf screen must have on it once it has settled, per window size.
 *
 * A gate that only prints the numbers still needs a person to read them, and a person is not
 * always looking. The tape count is exact: a shelf that lays out one tape instead of the rack
 * is the failure this exists to catch. The wall width is the content width the shelf measured,
 * which lands within a few pixels of the same number at both sizes, so it is allowed a small
 * tolerance rather than pretending to be pixel-stable.
 */
const EXPECT = {
  "playlists@900x640": { tapes: 10, wall: 1288 },
  "playlists@1280x800": { tapes: 10, wall: 1288 },
  "library@900x640": { tapes: 14, wall: 4938 },
  "library@1280x800": { tapes: 20, wall: 4943 },
};
const WALL_TOLERANCE = 10;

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
  let numbers = null;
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
      const sheetTop = dom.out.match(/data-sheet-top="(-?\d+)"/)?.[1];
      const sheetBottom = dom.out.match(/data-sheet-bottom="(-?\d+)"/)?.[1];
      const sheetHeight = dom.out.match(/data-sheet-height="(\d+)"/)?.[1];
      const deckHeight = dom.out.match(/data-deck-height="(\d+)"/)?.[1];
      const viewportHeight = dom.out.match(/data-viewport-height="(\d+)"/)?.[1];
      state = tapes ? `  [${tapes} tapes, wall ${wall}px]` : "";
      if (sheetTop) {
        state += `  [deck ${deckHeight}px, sheet ${sheetTop}..${sheetBottom} (${sheetHeight}px), viewport ${viewportHeight}px]`;
      }
      numbers = tapes ? { tapes: Number(tapes), wall: Number(wall) } : null;
      break;
    }
  }
  const shot = await run([...BASE, `--virtual-time-budget=${budget}`, window_, `--screenshot=${file}`, url]);
  return { file, ok: shot.code === 0, settled, state, numbers };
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

/** Does this settled frame hold what this screen is supposed to hold? */
function expectation(screen, size, shot) {
  const want = EXPECT[`${screen}@${size.width}x${size.height}`];
  if (!want) return "";
  if (!shot.numbers) return "the screen has no shelf, but this size expects one";
  if (shot.numbers.tapes !== want.tapes) {
    return `${shot.numbers.tapes} tapes, expected ${want.tapes}`;
  }
  if (Math.abs(shot.numbers.wall - want.wall) > WALL_TOLERANCE) {
    return `wall ${shot.numbers.wall}px, expected ${want.wall}px`;
  }
  return "";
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
        const note = shot.settled ? "" : "  [UNSETTLED: the page never reported that it stopped moving]";
        const wrong = expectation(screen, size, shot);
        results.push({ screen, ...size, ...shot, wrong });
        console.log(`${shot.ok && !wrong ? "wrote" : "FAILED"} ${shot.file}${shot.state}${note}${wrong ? `  [${wrong}]` : ""}`);
      }
    }
    const failed = results.filter((entry) => !entry.ok || !entry.settled || entry.wrong);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill(); }
  }
}

void main();
