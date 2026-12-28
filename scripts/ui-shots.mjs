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

async function shoot(screen, size) {
  const url = `http://localhost:${PORT}/index.html?screen=${screen}`;
  const file = path.join(OUT, `${screen}-${size.width}x${size.height}.png`);
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    // A still frame, not a frame caught mid-animation: the app already has a reduced-motion
    // mode, so ask for it instead of racing a 700ms transition with a timer.
    "--force-prefers-reduced-motion",
    // Let the lyrics land, the panel bring itself into view and the animations settle: a
    // short budget catches the deck mid-transition, which proves nothing about the layout.
    "--virtual-time-budget=9000",
    `--window-size=${size.width},${size.height}`,
    `--screenshot=${file}`,
    url,
  ];
  const code = await new Promise((resolve) => {
    const child = spawn(CHROME, args, { stdio: "ignore" });
    child.on("exit", resolve);
    child.on("error", () => resolve(-1));
  });
  return { file, ok: code === 0 };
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
        console.log(`${shot.ok ? "wrote" : "FAILED"} ${shot.file}`);
      }
    }
    const failed = results.filter((entry) => !entry.ok);
    process.exitCode = failed.length ? 1 : 0;
  } finally {
    server.kill();
  }
}

void main();
