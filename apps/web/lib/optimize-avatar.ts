/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const MAX_AVATAR_EDGE = 384;

export const avatarDimensions = (width: number, height: number) => {
  const ratio = Math.min(1, MAX_AVATAR_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
};

/** Shrink profile photos before upload. Keep the original if this browser cannot convert it. */
export async function optimizeAvatar(file: File): Promise<File> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return file;
  let bitmap: ImageBitmap | undefined;
  const canvas = document.createElement("canvas");
  try {
    bitmap = await createImageBitmap(file);
    const dimensions = avatarDimensions(bitmap.width, bitmap.height);
    if (file.type === "image/webp" && bitmap.width === dimensions.width && bitmap.height === dimensions.height)
      return file;
    canvas.width = dimensions.width;
    canvas.height = dimensions.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
    if (result?.type !== "image/webp") return file;
    return new File([result], `${file.name.replace(/\.[^.]+$/, "")}.webp`, { type: result.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}
