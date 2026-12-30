import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The version the app reports is package.json's, read here rather than imported into
// the bundle: the whole file, dependencies and all, would otherwise be inlined.
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

export default defineConfig({
  // The local library is off in the build that ships again: 0.14.0 turned it on so there would be
  // a build that could prove a file plays, and no proof came back. The answer is written out rather
  // than left absent, so a build says off instead of saying nothing.
  define: { __APP_VERSION__: JSON.stringify(version), __LOCAL_LIBRARY__: "false" },
  plugins: [react()],
  clearScreen: false,
  server: { host: "127.0.0.1", port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    // Two pages: the main window and the tray strip. The tray window loads the second one.
    rollupOptions: { input: { main: "index.html", tray: "tray.html" } },
    // WebView2 on Windows is Chromium 105 or newer. Everywhere else this is only
    // the browser preview, and "safari13" cannot be emitted by the current
    // bundler at all: it fails on ordinary destructuring.
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "es2022",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG)
  }
});
