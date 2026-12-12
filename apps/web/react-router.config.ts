import fs from "node:fs";
import path from "node:path";
import type { Config } from "@react-router/dev/config";
import { SW_RELEASE_PLACEHOLDER, stampServiceWorkerReleaseSource } from "./components/team-ops/pwa/app-updater.helpers";

export default {
  appDirectory: "app",
  future: {
    // Without this Vite's dep scanner has no entries, so deps behind route chunks
    // are discovered mid-session, forcing a re-optimization + full page reload.
    unstable_optimizeDeps: true,
  },
  // Web runs as a client-side app; build a static client bundle only
  ssr: false,
  buildEnd() {
    const swPath = path.resolve(import.meta.dirname, "build/client/team-ops-sw.js");
    const assetsDir = path.resolve(import.meta.dirname, "build/client/assets");
    if (!fs.existsSync(swPath) || !fs.existsSync(assetsDir)) return;
    const source = fs.readFileSync(swPath, "utf8");
    if (!source.includes(SW_RELEASE_PLACEHOLDER)) return;
    const manifestFile = fs.readdirSync(assetsDir).find((name) => /^manifest-[A-Za-z0-9_-]+\.js$/.test(name));
    const releaseId = manifestFile ? `/assets/${manifestFile}` : `build-${Date.now()}`;
    fs.writeFileSync(swPath, stampServiceWorkerReleaseSource(source, releaseId), "utf8");
  },
} satisfies Config;
