import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    // FFmpeg creates a module worker; Vite's dependency pre-bundler must not rewrite it.
    exclude: ["@ffmpeg/ffmpeg"],
  },
  server: { host: "0.0.0.0", port: 3000, allowedHosts: true }
});
