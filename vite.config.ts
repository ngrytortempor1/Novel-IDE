import { defineConfig } from "vite";
export default defineConfig({
  root: "apps/desktop",
  base: "./",
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
  },
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
});
