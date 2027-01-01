import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

// Run after the production build. React Router's static shell lists only the root preloads.
const client = new URL("./build/client/", import.meta.url);
const html = readFileSync(new URL("index.html", client), "utf8");
const manifestPath = html.match(/\/assets\/manifest-[\w-]+\.js/)?.[0];
assert.ok(manifestPath, "The SPA shell must reference a release manifest");
const readAsset = (path) => readFileSync(new URL(path.slice(1), client));
const manifest = JSON.parse(
  readAsset(manifestPath)
    .toString()
    .replace(/^window\.__reactRouterManifest\s*=\s*/, "")
    .replace(/;\s*$/, "")
);

for (const [name, match] of [
  ["sign-in", (route) => route.index && route.id.endsWith("(home)/page")],
  ["workspace home", (route) => route.path === ":workspaceSlug"],
]) {
  test(`${name} keeps its initial JS request count and transfer size bounded`, () => {
    const { entry, routes } = manifest;
    let route = Object.values(routes).find(match);
    assert.ok(route, `Missing ${name} route`);
    const scripts = new Set([manifestPath, entry.module, ...entry.imports]);
    while (route) {
      scripts.add(route.module);
      for (const path of route.imports ?? []) scripts.add(path);
      route = routes[route.parentId];
    }

    // Budget the static dependency graph only. Interactive lazy imports are checked in Chrome.
    const bytes = [...scripts].reduce((total, path) => total + gzipSync(readAsset(path)).length, 0);
    assert.ok(scripts.size <= 35, `${scripts.size} initial scripts`);
    assert.ok(bytes <= 2_200_000, `${bytes} gzipped bytes`);
  });
}
