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
  let budget = 20000;
  for (const attempt of [20000, 45000]) {
    budget = attempt;
    const dom = await run([...BASE, `--virtual-time-budget=${budget}`, window_, "--dump-dom", url]);
    if (dom.out.includes('data-settled="true"')) { settled = true; break; }
  }
  const shot = await run([...BASE, `--virtual-time-budget=${budget}`, window_, `--screenshot=${file}`, url]);
  return { file, ok: shot.code === 0, settled };
}

async function main() {
  const requested = process.argv.slice(2);
  const screens = requested.length ? requested : SCREENS;
  await mkdir(OUT, { recursive: true });

  const server = spawn(
    "npx",
    ["vite", "--config", "scripts/ui-shots/vite.config.mjs", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore" },
  );
  try {
    await delay(6000);
    const results = [];
    for (const screen of screens) {
      for (const size of SIZES) {
        const shot = await shoot(screen, size);
        results.push({ screen, ...size, ...shot });
        const note = shot.settled ? "" : "  [UNSETTLED: the page never reported that it stopped moving]";
        console.log(`${shot.ok ? "wrote" : "FAILED"} ${shot.file}${note}`);
      }
    }
    const failed = results.filter((entry) => !entry.ok || !entry.settled);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    server.kill();
  }
}

void main();
