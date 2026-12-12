/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export const CHECK_EVERY_MS = 60 * 1000;
export const MIN_CHECK_GAP_MS = 30 * 1000;
export const AUTO_UPDATE_DELAY_MS = 1200;
export const WARM_DELAY_MS = 30 * 1000;
export const WARM_MAX_FILES = 40;
// Every build gets a new React Router manifest file; its name is the release.
export const RELEASE_PATTERN = /\/assets\/manifest-[A-Za-z0-9_-]+\.js/;
export const SW_RELEASE_PLACEHOLDER = "__ULTRA_PLANE_RELEASE__";
export const FORCED_RELOAD_KEY = "ultra-plane-forced-release";
export const FORCED_RELOAD_WINDOW_MS = 2 * 60 * 1000;

export type TNetworkInformationLike =
  | {
      saveData?: boolean;
      effectiveType?: string;
      rtt?: number;
      downlink?: number;
    }
  | null
  | undefined;

export const shouldWarmAssetsOnConnection = (connection: TNetworkInformationLike): boolean => {
  if (!connection) return true;
  if (connection.saveData) return false;
  if (
    connection.effectiveType === "slow-2g" ||
    connection.effectiveType === "2g" ||
    connection.effectiveType === "3g"
  ) {
    return false;
  }
  if (typeof connection.rtt === "number" && connection.rtt > 400) return false;
  if (typeof connection.downlink === "number" && connection.downlink > 0 && connection.downlink < 1.5) {
    return false;
  }
  return true;
};

export const shouldRunReleaseCheck = (lastCheckedAt: number, now = Date.now(), minGapMs = MIN_CHECK_GAP_MS): boolean =>
  lastCheckedAt <= 0 || now - lastCheckedAt >= minGapMs;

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
