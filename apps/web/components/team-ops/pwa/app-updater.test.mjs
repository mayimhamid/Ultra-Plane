import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FORCED_RELOAD_KEY,
  FORCED_RELOAD_WINDOW_MS,
  MIN_CHECK_GAP_MS,
  SW_RELEASE_PLACEHOLDER,
  isRealRelease,
  markForcedReloadForRelease,
  shouldAutoReloadForRelease,
  shouldRunReleaseCheck,
  shouldWarmAssetsOnConnection,
  stampServiceWorkerReleaseSource,
} from "./app-updater.helpers.ts";

const makeStorage = () => {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
};

test("first-time new release triggers auto-reload and records FORCED_RELOAD_KEY", () => {
  const storage = makeStorage();
  const release = "/assets/manifest-abc123.js";
  const now = 1_000_000;

  assert.equal(shouldAutoReloadForRelease(storage, release, now), true);
  assert.equal(markForcedReloadForRelease(storage, release, now), true);
  assert.deepEqual(JSON.parse(storage.getItem(FORCED_RELOAD_KEY)), { release, at: now });
});

test("same release within FORCED_RELOAD_WINDOW_MS prevents a reload loop", () => {
  const storage = makeStorage();
  const release = "/assets/manifest-abc123.js";
  const now = 1_000_000;

  markForcedReloadForRelease(storage, release, now);
  assert.equal(shouldAutoReloadForRelease(storage, release, now + 10_000), false);
  assert.equal(shouldAutoReloadForRelease(storage, release, now + FORCED_RELOAD_WINDOW_MS - 1), false);
});

test("subsequent newer release auto-reloads immediately even within the 2-minute window", () => {
  const storage = makeStorage();
  const first = "/assets/manifest-abc123.js";
  const second = "/assets/manifest-def456.js";
  const now = 1_000_000;

  markForcedReloadForRelease(storage, first, now);
  assert.equal(shouldAutoReloadForRelease(storage, second, now + 5_000), true);
});

test("same release is allowed again after FORCED_RELOAD_WINDOW_MS expires", () => {
  const storage = makeStorage();
  const release = "/assets/manifest-abc123.js";
  const now = 1_000_000;

  markForcedReloadForRelease(storage, release, now);
  assert.equal(shouldAutoReloadForRelease(storage, release, now + FORCED_RELOAD_WINDOW_MS), true);
});

test("blocked or throwing storage returns false safely without throwing", () => {
  const broken = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };

  assert.equal(shouldAutoReloadForRelease(broken, "/assets/manifest-abc123.js"), false);
  assert.equal(markForcedReloadForRelease(broken, "/assets/manifest-abc123.js"), false);
  assert.equal(shouldAutoReloadForRelease(null, "/assets/manifest-abc123.js"), false);
});

test("stampServiceWorkerReleaseSource stamps the manifest release ID and isRealRelease rejects placeholders", () => {
  const template = `const RELEASE = "${SW_RELEASE_PLACEHOLDER}"; const CACHE = "ultra-plane-v3-" + RELEASE;`;
  const stamped = stampServiceWorkerReleaseSource(template, "/assets/manifest-xyz999.js");

  assert.equal(stamped, 'const RELEASE = "/assets/manifest-xyz999.js"; const CACHE = "ultra-plane-v3-" + RELEASE;');
  assert.equal(isRealRelease(SW_RELEASE_PLACEHOLDER), false);
  assert.equal(isRealRelease(`prefix-${SW_RELEASE_PLACEHOLDER}`), false);
  assert.equal(isRealRelease(""), false);
  assert.equal(isRealRelease("/assets/manifest-xyz999.js"), true);
});

test("shouldWarmAssetsOnConnection skips slow, high-RTT, or data-saver connections", () => {
  assert.equal(shouldWarmAssetsOnConnection(null), true);
  assert.equal(shouldWarmAssetsOnConnection(undefined), true);
  assert.equal(shouldWarmAssetsOnConnection({ saveData: true, effectiveType: "4g", rtt: 50, downlink: 10 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "slow-2g", rtt: 100, downlink: 5 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "2g", rtt: 100, downlink: 5 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "3g", rtt: 100, downlink: 5 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "4g", rtt: 450, downlink: 5 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "4g", rtt: 150, downlink: 1.0 }), false);
  assert.equal(shouldWarmAssetsOnConnection({ effectiveType: "4g", rtt: 150, downlink: 5.0 }), true);
});

test("shouldRunReleaseCheck enforces minimum gap between release checks", () => {
  const now = 1_000_000;
  assert.equal(shouldRunReleaseCheck(0, now), true);
  assert.equal(shouldRunReleaseCheck(now - 5_000, now), false);
  assert.equal(shouldRunReleaseCheck(now - (MIN_CHECK_GAP_MS - 1), now), false);
  assert.equal(shouldRunReleaseCheck(now - MIN_CHECK_GAP_MS, now), true);
});
