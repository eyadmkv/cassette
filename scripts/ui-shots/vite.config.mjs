import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "node:path";

// The app reads its version from this define; without it here the harness page throws on mount
// and every screen renders blank, which is what a screenshot of nothing looks like.
const { version } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../package.json"), "utf8"));

// The screenshots render the real app with only the Tauri bridge replaced.
export default defineConfig({
  root: path.resolve(import.meta.dirname),
  plugins: [react()],
  // The harness shoots the build a person can reach, and that build has the local library off
  // again. The answer is written out rather than left absent for the same reason it is in the app:
  // a build has to say off, not say nothing.
  define: { __APP_VERSION__: JSON.stringify(version), __LOCAL_LIBRARY__: "false" },
  resolve: {
    // Every importer of the Tauri bridge, whichever relative path it uses.
    alias: [
      { find: /^\.\.\/native$/, replacement: path.resolve(import.meta.dirname, "stub-native.ts") },
      // The app screen needs a session that is already playing; nothing else about it is replaced.
      { find: /^\.\/lib\/session$/, replacement: path.resolve(import.meta.dirname, "stub-session.ts") },
      // Settings' folder panel asks the local commands; a browser build has none, so it answers
      // from fixtures instead of photographing an empty screen.
      { find: /^\.\/lib\/local\/client$/, replacement: path.resolve(import.meta.dirname, "stub-local-client.ts") },
      // The library hook reaches the same commands by a shorter path from inside the folder.
      { find: /^\.\/client$/, replacement: path.resolve(import.meta.dirname, "stub-local-client.ts") },
      // The lyrics provider asks for the words beside a file by the longer path.
      { find: /^\.\.\/local\/client$/, replacement: path.resolve(import.meta.dirname, "stub-local-client.ts") },
      { find: /^\.\.\/\.\.\/src\/lib\/native$/, replacement: path.resolve(import.meta.dirname, "stub-native.ts") },
    ],
  },
  server: { fs: { allow: [path.resolve(import.meta.dirname, "../..")] } },
});
