import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const pkg = JSON.parse(readFileSync(resolve(__dirname, "package.json"), "utf8")) as {
  version?: string;
};
const baseVersion = pkg.version || "0.2.1";
const shaShort = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  ""
).slice(0, 7);
const buildOtaVersion = shaShort ? `${baseVersion}+${shaShort}` : "dev";

export default defineConfig({
  envDir: "../..",
  define: {
    __VARENDAL_APP_VERSION__: JSON.stringify(baseVersion),
    __VARENDAL_OTA_VERSION__: JSON.stringify(buildOtaVersion),
  },
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      "/ws": {
        target: "ws://127.0.0.1:3001",
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
