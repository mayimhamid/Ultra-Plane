import assert from "node:assert/strict";
import { test } from "node:test";
import {
  avatarDimensions,
  getUnsplashProjectCoverURL,
  optimizeAvatar,
  optimizeProjectCover,
} from "./optimize-image.ts";

test("avatar sizing keeps the aspect ratio and never enlarges the image", () => {
  assert.deepEqual(avatarDimensions(4032, 3024), { width: 384, height: 288 });
  assert.deepEqual(avatarDimensions(1080, 1920), { width: 216, height: 384 });
  assert.deepEqual(avatarDimensions(48, 48), { width: 48, height: 48 });
  assert.deepEqual(avatarDimensions(1, 2000), { width: 1, height: 384 });
});

test("Unsplash project covers request WebP within a width limit and keep attribution parameters", () => {
  const url = new URL(
    getUnsplashProjectCoverURL("https://images.unsplash.com/photo-123?auto=format,compress&w=3200&ixid=abc&fit=crop")
  );
  assert.equal(url.searchParams.get("fm"), "webp");
  assert.equal(url.searchParams.get("w"), "1440");
  assert.equal(url.searchParams.get("auto"), "compress");
  assert.equal(url.searchParams.get("ixid"), "abc");
  assert.equal(url.searchParams.get("fit"), "crop");
  assert.equal(
    new URL(getUnsplashProjectCoverURL("https://images.unsplash.com/photo-123?w=720")).searchParams.get("w"),
    "720"
  );
  for (const src of [
    "/api/assets/cover.jpg",
    "https://example.com/photo.jpg",
    "https://images.unsplash.com/photo?s=abc",
  ]) {
    assert.equal(getUnsplashProjectCoverURL(src), src);
  }
});

test("project covers are sized for banners and keep a smaller original or unsupported type", async (t) => {
  const resize = t.mock.fn();
  const canvas = {
    getContext: () => ({ drawImage: resize }),
    toBlob: (callback) => callback(new Blob(["webp"], { type: "image/webp" })),
  };
  const before = { document: globalThis.document, createImageBitmap: globalThis.createImageBitmap };
  globalThis.document = { createElement: () => canvas };
  globalThis.createImageBitmap = async () => ({ width: 3200, height: 1600, close() {} });
  try {
    const photo = new File(["original photo"], "cover.jpg", { type: "image/jpeg" });
    const result = await optimizeProjectCover(photo);
    assert.equal(result.name, "cover.webp");
    assert.equal(result.type, "image/webp");
    assert.deepEqual(resize.mock.calls[0].arguments.slice(1), [0, 0, 1440, 720]);

    const smallPhoto = new File(["abc"], "small.jpg", { type: "image/jpeg" });
    assert.equal(await optimizeProjectCover(smallPhoto), smallPhoto);
    const animation = new File(["animation"], "cover.gif", { type: "image/gif" });
    assert.equal(await optimizeProjectCover(animation), animation);
    assert.equal(resize.mock.callCount(), 2);
  } finally {
    Object.assign(globalThis, before);
  }
});

test("avatar upload converts a photo and keeps the original on unsupported encoders", async (t) => {
  const source = new File(["original"], "profile.jpg", { type: "image/jpeg" });
  let encoding = "image/webp";
  const drawImage = t.mock.fn();
  const close = t.mock.fn();
  const canvas = {
    getContext: () => ({ drawImage }),
    toBlob: (callback) => callback(new Blob(["encoded"], { type: encoding })),
  };
  const before = { document: globalThis.document, createImageBitmap: globalThis.createImageBitmap };
  globalThis.document = { createElement: () => canvas };
  globalThis.createImageBitmap = async () => ({ width: 1200, height: 900, close });
  try {
    const result = await optimizeAvatar(source);
    assert.equal(result.type, "image/webp");
    assert.equal(result.name, "profile.webp");
    assert.deepEqual(drawImage.mock.calls[0].arguments.slice(1), [0, 0, 384, 288]);
    encoding = "image/png";
    assert.equal(await optimizeAvatar(source), source);
    assert.equal(close.mock.callCount(), 2);
  } finally {
    Object.assign(globalThis, before);
  }
});
