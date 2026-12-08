import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  define: {
    // Build number shown in About: the build date, e.g. 20261124.
    __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 10).replace(/-/g, "")),
  },
  build: {
    target: "safari15",
    outDir: "dist",
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, "index.html"), about: resolve(import.meta.dirname, "about.html") },
    },
  },
});
