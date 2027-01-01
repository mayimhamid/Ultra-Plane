/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export function LogoSpinner() {
  return (
    <div className="relative flex items-center justify-center" role="status" aria-label="Loading">
      <img src="/icons/icon-192x192.png" alt="" className="size-6 rounded-md sm:size-11 sm:rounded-lg" />
      <span className="absolute -inset-1.5 rounded-full border-2 border-current/20 border-t-current motion-safe:animate-spin" />
    </div>
  );
}
