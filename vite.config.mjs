import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The site keeps the same outputs as before: a folder named "build" (server.js
// serves it) with fingerprinted files under "static" (vercel.json caches them).
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "REACT_APP_"), ...process.env };
  return {
    plugins: [react()],
    server: { port: 3000 },
    build: { outDir: "build", assetsDir: "static", target: ["chrome100", "safari15.4", "firefox100"], cssMinify: false, chunkSizeWarningLimit: 900 },
    define: { "process.env.REACT_APP_API_URL": JSON.stringify(env.REACT_APP_API_URL || "") },
  };
});
