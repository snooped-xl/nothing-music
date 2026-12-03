// SPDX-License-Identifier: AGPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { artworkReader, thumbnail } from "../src/artwork";

const swatch = (colour: string) =>
  sharp({ create: { width: 22, height: 13, channels: 3, background: colour } });
function taggedTrack(images: { type: number; bytes: Buffer }[]) {
  const frames = images.map(({ type, bytes }) => {
    const payload = Buffer.concat([
      Buffer.from("\0image/jpeg\0", "binary"),
      Buffer.from([type, 0]),
      bytes,
    ]);
    const header = Buffer.alloc(10);
    header.write("APIC");
    header.writeUInt32BE(payload.length, 4);
    return Buffer.concat([header, payload]);
  });
  const tag = Buffer.concat(frames);
  const size = Buffer.from([21, 14, 7, 0].map((s) => (tag.length >>> s) & 127));
  const frame = Buffer.alloc(417);
  frame.set([255, 251, 144, 0]);
  return Buffer.concat([
    Buffer.from("ID3\x03\0\0", "binary"),
    size,
    tag,
    frame,
    frame,
    frame,
  ]);
}
test("artwork is decoded by bytes, a broken front can fall through, and a valid front wins", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "music-art-"));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const webp = await swatch("teal").webp().toBuffer(),
    jpeg = await swatch("red").jpeg().toBuffer();
  const expected = await thumbnail(webp);
  assert.ok(expected);
  assert.equal((await sharp(expected).metadata()).format, "png");
  const reader = artworkReader(join(dir, "cache")),
    file = join(dir, "Song [Live] #1.mp3");
  for (const [i, images] of [
    [
      { type: 4, bytes: jpeg },
      { type: 3, bytes: webp },
    ],
    [
      { type: 3, bytes: Buffer.from("invalid") },
      { type: 4, bytes: webp },
    ],
  ].entries()) {
    await writeFile(file, taggedTrack(images));
    assert.deepEqual(
      await reader.read(String(i).repeat(64), file, "Song.mp3"),
      expected,
    );
  }
  assert.equal(await thumbnail(Buffer.from("invalid")), null);
});
test("sidecar artwork follows the original filename and rescan replaces a placeholder or stale image", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "music-sidecar-"));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const reader = artworkReader(join(dir, "cache")),
    hash = "a".repeat(64),
    file = join(dir, hash + "-Song.opus");
  await writeFile(file, taggedTrack([]));
  assert.equal(await reader.read(hash, file, "Song.opus"), null);
  const gif = await swatch("green").gif().toBuffer(),
    webp = await swatch("blue").webp().toBuffer();
  await writeFile(join(dir, "FOLDER.JPEG"), webp);
  await writeFile(join(dir, "sOnG.GIF"), gif);
  reader.rescan();
  assert.deepEqual(
    await reader.read(hash, file, "Song.opus"),
    await thumbnail(gif),
  );
  await rm(join(dir, "sOnG.GIF"));
  reader.rescan();
  assert.deepEqual(
    await reader.read(hash, file, "Song.opus"),
    await thumbnail(webp),
  );
});

test("BMP cover rows, padding and reserved bytes decode into the original pixels", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "music-bmp-"));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const reader = artworkReader(join(dir, "cache"));
  const file = join(dir, "Colours.mp3");
  const pixels = Buffer.from([255, 0, 0, 0, 0, 255]);
  for (const { depth, height, rows } of [
    { depth: 24, height: 2, rows: [255, 0, 0, 99, 0, 0, 255, 99] },
    { depth: 32, height: -2, rows: [0, 0, 255, 0, 255, 0, 0, 0] },
  ]) {
    const bmp = Buffer.alloc(54 + rows.length);
    bmp.write("BM");
    bmp.writeUInt32LE(bmp.length, 2);
    bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(1, 18);
    bmp.writeInt32LE(height, 22);
    bmp.writeUInt16LE(1, 26);
    bmp.writeUInt16LE(depth, 28);
    bmp.set(rows, 54);
    await writeFile(file, taggedTrack([{ type: 3, bytes: bmp }]));
    const result = await reader.read(
      String(depth).repeat(32),
      file,
      "Colours.mp3",
    );
    assert.ok(result);
    assert.deepEqual(await sharp(result).raw().toBuffer(), pixels);
    assert.equal(await thumbnail(bmp.subarray(0, bmp.length - 1)), null);
    bmp.writeInt32LE(0x7fffffff, 18);
    assert.equal(await thumbnail(bmp), null);
  }
});

function asfObject(id: string, body: Buffer) {
  const header = Buffer.alloc(24);
  header.write(id, "hex");
  header.writeBigUInt64LE(BigInt(24 + body.length), 16);
  return Buffer.concat([header, body]);
}

function wmPictureRecord(
  bytes: Buffer,
  type: number,
  extended: boolean,
  declaredSize = bytes.length,
) {
  const picture = Buffer.alloc(5);
  picture[0] = type;
  picture.writeUInt32LE(declaredSize, 1);
  const value = Buffer.concat([
    picture,
    Buffer.from("image/jpeg\0例🎵\0", "utf16le"),
    bytes,
  ]);
  const name = Buffer.from("WM/Picture\0", "utf16le");
  if (extended) {
    const nameLength = Buffer.alloc(2);
    nameLength.writeUInt16LE(name.length);
    const fields = Buffer.alloc(4);
    fields.writeUInt16LE(1);
    fields.writeUInt16LE(value.length, 2);
    return Buffer.concat([nameLength, name, fields, value]);
  }
  const fields = Buffer.alloc(12);
  fields.writeUInt16LE(name.length, 4);
  fields.writeUInt16LE(1, 6);
  fields.writeUInt32LE(value.length, 8);
  return Buffer.concat([fields, name, value]);
}

test("ASF WM/Picture respects attribute bounds, UTF-16 fields and the front-cover type", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "music-wma-"));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const reader = artworkReader(join(dir, "cache"));
  const file = join(dir, "Track.wma");
  const front = await swatch("teal").jpeg().toBuffer();
  const back = await swatch("violet").png().toBuffer();
  for (const extended of [true, false]) {
    const broken = wmPictureRecord(back, 3, extended, 0xffffffff);
    let object = asfObject(
      extended
        ? "40a4d0d207e3d21197f000a0c95ea850"
        : "941c23449894d149a1411d134e457054",
      Buffer.concat([
        Buffer.from([3, 0]),
        wmPictureRecord(back, 4, extended),
        broken,
        wmPictureRecord(front, 3, extended),
      ]),
    );
    if (!extended) {
      const extension = Buffer.alloc(22);
      extension.writeUInt32LE(object.length, 18);
      object = asfObject(
        "b503bf5f2ea9cf118ee300c00c205365",
        Buffer.concat([extension, object]),
      );
    }
    const header = asfObject(
      "3026b2758e66cf11a6d900aa0062ce6c",
      Buffer.concat([Buffer.from([1, 0, 0, 0, 1, 2]), object]),
    );
    await writeFile(file, header);
    assert.deepEqual(
      await reader.read(
        extended ? "1".repeat(64) : "2".repeat(64),
        file,
        "Track.wma",
      ),
      await thumbnail(front),
    );
  }
});
