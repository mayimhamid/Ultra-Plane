/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const MAX_AVATAR_EDGE = 384;
const MAX_PROJECT_COVER_EDGE = 1440;

const fitImage = (width: number, height: number, maxEdge: number) => {
  const ratio = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
};

export const avatarDimensions = (width: number, height: number) => fitImage(width, height, MAX_AVATAR_EDGE);

export const optimizeAvatar = (file: File) => encodeWebP(file, MAX_AVATAR_EDGE, false);

export const optimizeProjectCover = (file: File) => encodeWebP(file, MAX_PROJECT_COVER_EDGE, true);

export function getUnsplashProjectCoverURL(src: string): string {
  // Other providers and internal asset URLs keep their original parameters.
  if (!src.startsWith("https://images.unsplash.com/")) return src;
  const url = new URL(src);
  if (url.searchParams.has("s")) return src;

  const auto = url.searchParams
    .get("auto")
    ?.split(",")
    .filter((setting) => setting !== "format");
  if (auto?.length) url.searchParams.set("auto", auto.join(","));
  else url.searchParams.delete("auto");

  const width = Number(url.searchParams.get("w"));
  if (!(width > 0 && width <= MAX_PROJECT_COVER_EDGE)) url.searchParams.set("w", String(MAX_PROJECT_COVER_EDGE));
  url.searchParams.set("fm", "webp");
  return url.href;
}

async function encodeWebP(file: File, maxEdge: number, keepSmallerOriginal: boolean): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return file;
  let bitmap: ImageBitmap | undefined;
  const canvas = document.createElement("canvas");
  try {
    bitmap = await createImageBitmap(file);
    const dimensions = fitImage(bitmap.width, bitmap.height, maxEdge);
    if (file.type === "image/webp" && bitmap.width === dimensions.width && bitmap.height === dimensions.height)
      return file;
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (result?.type !== "image/webp" || (keepSmallerOriginal && result.size >= file.size)) return file;
    return new File([result], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: result.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}
