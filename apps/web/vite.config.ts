import path from "node:path";
import * as dotenv from "dotenv";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

dotenv.config({ path: path.resolve(__dirname, ".env") });

// Expose only vars starting with VITE_
const viteEnv = Object.keys(process.env)
  .filter((k) => k.startsWith("VITE_"))
  .reduce<Record<string, string>>((a, k) => {
    a[k] = process.env[k] ?? "";
    return a;
  }, {});

export default defineConfig(({ isSsrBuild }) => ({
  define: {
    "process.env": JSON.stringify(viteEnv),
  },
  build: {
    assetsInlineLimit: 0,
    ...(!isSsrBuild
      ? {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "framework",
                    test: /node_modules[\\/](?:react|react-dom|react-router|scheduler|mobx|mobx-react|mobx-utils|swr|next-themes)[\\/]/,
                    priority: 40,
                  },
                  {
                    name: "heavy-vendor",
                    test: /node_modules[\\/](?:@tiptap|prosemirror-[^\\/]+|recharts|d3-[^\\/]+|emoji-picker-react|lowlight|highlight\.js|katex)[\\/]/,
                    priority: 35,
                    entriesAware: true,
                    entriesAwareMergeThreshold: 64_000,
                    maxSize: 400_000,
                  },
                  {
                    name: "ui-vendor",
                    test: /node_modules[\\/](?:@makeplane[\\/]propel|@headlessui|@floating-ui|@radix-ui|@base-ui|lucide-react)[\\/]/,
                    priority: 30,
                    entriesAware: true,
                    entriesAwareMergeThreshold: 64_000,
                    maxSize: 350_000,
                  },
                  {
                    name: "vendor",
                    test: /node_modules[\\/]/,
                    priority: 20,
                    entriesAware: true,
                    entriesAwareMergeThreshold: 48_000,
                    maxSize: 350_000,
                  },
                  {
                    name: "app-shared",
                    minShareCount: 2,
                    priority: 10,
                    entriesAware: true,
                    entriesAwareMergeThreshold: 48_000,
                    maxSize: 350_000,
                  },
                ],
              },
            },
          },
        }
      : {}),
  },
  plugins: [reactRouter(), tsconfigPaths({ projects: [path.resolve(__dirname, "tsconfig.json")] })],
  resolve: {
    alias: {
      // Next.js compatibility shims used within web
      "next/link": path.resolve(__dirname, "app/compat/next/link.tsx"),
      "next/navigation": path.resolve(__dirname, "app/compat/next/navigation.ts"),
      "next/script": path.resolve(__dirname, "app/compat/next/script.tsx"),
    },
    dedupe: ["react", "react-dom"],
  },
  server: {
    host: "127.0.0.1",
  },
  // No SSR-specific overrides needed; alias resolves to ESM build
}));
