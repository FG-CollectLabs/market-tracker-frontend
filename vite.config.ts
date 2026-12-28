import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { versionJson } from "./src/lib/versionFile.ts";

// Writes dist/version.json: the commit being built (GITHUB_SHA in CI), "unknown" locally (collectibles-hq#192).
const versionFile: Plugin = {
  name: "version-json",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: versionJson(process.env.GITHUB_SHA) });
  },
};


export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiTarget = env.VITE_API_URL ?? "http://localhost:8080";
  const isGhPages = env.VITE_GH_PAGES === "1";
  return {
    base: isGhPages ? "/" : "/",
    plugins: [react(), versionFile],
    server: {
      port: 5175,
      proxy: {
        "/v1": { target: apiTarget, changeOrigin: true },
        "/healthz": { target: apiTarget, changeOrigin: true },
      },
    },
  };
});
