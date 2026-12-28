import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// The screenshots render the real app with only the Tauri bridge replaced.
export default defineConfig({
  root: path.resolve(import.meta.dirname),
  plugins: [react()],
  resolve: {
    // Every importer of the Tauri bridge, whichever relative path it uses.
    alias: [
      { find: /^\.\.\/native$/, replacement: path.resolve(import.meta.dirname, "stub-native.ts") },
      { find: /^\.\.\/\.\.\/src\/lib\/native$/, replacement: path.resolve(import.meta.dirname, "stub-native.ts") },
    ],
  },
  server: { fs: { allow: [path.resolve(import.meta.dirname, "../..")] } },
});
