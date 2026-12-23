import { defineConfig } from "vite";
import { lightStates } from "./vite.light-states.js";

export default defineConfig({
  base: "./",
  plugins: [lightStates()],
  build: {
    target: "esnext",
    outDir: "dist",
    sourcemap: false,
  },
  optimizeDeps: {
    exclude: ["gaussian-splat-lite"],
  },
  server: {
    port: 5173,
    strictPort: false,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
