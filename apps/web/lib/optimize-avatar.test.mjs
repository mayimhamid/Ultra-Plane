import assert from "node:assert/strict";
import { test } from "node:test";
import { avatarDimensions, optimizeAvatar } from "./optimize-avatar.ts";

test("avatar sizing keeps the aspect ratio and never enlarges the image", () => {
  assert.deepEqual(avatarDimensions(4032, 3024), { width: 384, height: 288 });
  assert.deepEqual(avatarDimensions(1080, 1920), { width: 216, height: 384 });
  assert.deepEqual(avatarDimensions(48, 48), { width: 48, height: 48 });
  assert.deepEqual(avatarDimensions(1, 2000), { width: 1, height: 384 });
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
