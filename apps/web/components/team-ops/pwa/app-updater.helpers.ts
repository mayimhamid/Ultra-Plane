/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export const CHECK_EVERY_MS = 60 * 1000;
export const AUTO_UPDATE_DELAY_MS = 1200;
// Every build gets a new React Router manifest file; its name is the release.
export const RELEASE_PATTERN = /\/assets\/manifest-[A-Za-z0-9_-]+\.js/;
export const SW_RELEASE_PLACEHOLDER = "__ULTRA_PLANE_RELEASE__";
export const FORCED_RELOAD_KEY = "ultra-plane-forced-release";
export const FORCED_RELOAD_WINDOW_MS = 2 * 60 * 1000;

export const isRealRelease = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && !value.includes(SW_RELEASE_PLACEHOLDER);

export const shouldAutoReloadForRelease = (
  storage: Pick<Storage, "getItem"> | null | undefined,
  targetRelease: string,
  now = Date.now()
): boolean => {
  if (!storage || !isRealRelease(targetRelease)) return false;
  try {
    const raw = storage.getItem(FORCED_RELOAD_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { release?: unknown; at?: unknown };
    if (
      parsed.release === targetRelease &&
      typeof parsed.at === "number" &&
      Number.isFinite(parsed.at) &&
      now - parsed.at < FORCED_RELOAD_WINDOW_MS
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

export const markForcedReloadForRelease = (
  storage: Pick<Storage, "setItem"> | null | undefined,
  targetRelease: string,
  now = Date.now()
): boolean => {
  if (!storage || !isRealRelease(targetRelease)) return false;
  try {
    storage.setItem(FORCED_RELOAD_KEY, JSON.stringify({ release: targetRelease, at: now }));
    return true;
  } catch {
    return false;
  }
};

export const stampServiceWorkerReleaseSource = (source: string, releaseId: string): string =>
  source.split(SW_RELEASE_PLACEHOLDER).join(releaseId);
