// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { parseFile, type IAudioMetadata, type IPicture } from "music-metadata";
import sharp from "sharp";

const maxBytes = 32 * 1024 * 1024;
const rasterFormats = new Set(["jpeg", "png", "webp", "gif", "heif", "tiff"]);
const sidecarExtensions = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "avif",
  "gif",
  "tif",
  "tiff",
  "bmp",
];
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);

// Sharp's bundled libvips has no BMP loader. Decode Windows BI_RGB rows into
// the same RGB pipeline as the other formats, including padding and row order.
function bitmapImage(bytes: Buffer) {
  if (bytes.length < 54) return null;
  const offset = bytes.readUInt32LE(10);
  const header = bytes.readUInt32LE(14);
  const width = bytes.readInt32LE(18),
    signedHeight = bytes.readInt32LE(22);
  const height = Math.abs(signedHeight),
    depth = bytes.readUInt16LE(28);
  if (
    header < 40 ||
    offset < 14 + header ||
    width <= 0 ||
    !height ||
    bytes.readUInt16LE(26) !== 1 ||
    ![24, 32].includes(depth) ||
    bytes.readUInt32LE(30) !== 0
  )
    return null;

  const stride = Math.ceil((width * depth) / 32) * 4;
  if (height > Math.floor((bytes.length - offset) / stride)) return null;
  const rgb = Buffer.allocUnsafe(width * height * 3);
  let dest = 0;
  for (let y = 0; y < height; y++) {
    const row = signedHeight < 0 ? y : height - 1 - y;
    let src = offset + row * stride;
    for (let x = 0; x < width; x++, src += depth / 8) {
      rgb[dest++] = bytes[src + 2];
      rgb[dest++] = bytes[src + 1];
      rgb[dest++] = bytes[src];
    }
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } });
}

export async function thumbnail(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > maxBytes) return null;
  try {
    const bmp = bytes[0] === 0x42 && bytes[1] === 0x4d;
    const image = bmp
      ? bitmapImage(
          Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        )
      : sharp(bytes, { limitInputPixels: 64_000_000, pages: 1 });
    if (!image) return null;
    if (!bmp) {
      const { format } = await image.metadata();
      if (!format || !rasterFormats.has(format)) return null;
    }
    return await image
      .autoOrient()
      .resize(800, 800, { fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb")
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

function rank(picture: IPicture) {
  const labels = [picture.type, picture.name, picture.description].map(
    (v) => v?.trim().toLowerCase() ?? "",
  );
  if (
    labels.some((v) =>
      ["cover (front)", "front", "front cover", "frontcover", "cover"].includes(
        v,
      ),
    )
  )
    return 0;
  if (labels.some((v) => v.includes("icon") || v.includes("back"))) return 2;
  return 1;
}
const asfGuid = {
  header: "3026b2758e66cf11a6d900aa0062ce6c",
  extension: "b503bf5f2ea9cf118ee300c00c205365",
  description: "40a4d0d207e3d21197f000a0c95ea850",
  metadata: "eacbf8c5af5b77488467aa8c44fa4cca",
  library: "941c23449894d149a1411d134e457054",
};
const wmPicture = Buffer.from("WM/Picture\0", "utf16le");

function asfPicture(value: Buffer): IPicture | undefined {
  if (value.length < 9) return;
  const length = value.readUInt32LE(1);
  if (!length || length > maxBytes) return;
  // WM/Picture stores two null-terminated UTF-16LE fields before the pixels.
  const end = value.length - length;
  let pos = 5;
  function field() {
    const start = pos;
    for (; pos + 2 <= end; pos += 2) {
      if (value.readUInt16LE(pos) === 0) {
        const text = value.toString(
          "utf16le",
          start,
          Math.min(pos, start + 256),
        );
        pos += 2;
        return text;
      }
    }
  }
  const format = field(),
    description = field();
  if (format === undefined || description === undefined || pos !== end) return;
  const types = ["Other", "File icon", "Other file icon", "Front", "Back"];
  return {
    type: types[value[0]],
    format,
    description,
    data: value.subarray(pos),
  };
}

function asfAttributes(
  data: Buffer,
  extendedDescription: boolean,
  pictures: IPicture[],
) {
  if (data.length < 2) return;
  const count = data.readUInt16LE(0);
  let pos = 2;
  for (let i = 0; i < count; i++) {
    let nameAt: number, nameLength: number, type: number, size: number;
    if (extendedDescription) {
      if (pos + 2 > data.length) return;
      nameLength = data.readUInt16LE(pos);
      nameAt = pos + 2;
      pos = nameAt + nameLength;
      if (pos + 4 > data.length) return;
      type = data.readUInt16LE(pos);
      size = data.readUInt16LE(pos + 2);
      pos += 4;
    } else {
      if (pos + 12 > data.length) return;
      nameLength = data.readUInt16LE(pos + 4);
      type = data.readUInt16LE(pos + 6);
      size = data.readUInt32LE(pos + 8);
      nameAt = pos + 12;
      pos = nameAt + nameLength;
    }
    if (pos + size > data.length) return;
    if (
      type === 1 &&
      data.subarray(nameAt, nameAt + nameLength).equals(wmPicture)
    ) {
      const picture = asfPicture(data.subarray(pos, pos + size));
      if (picture) pictures.push(picture);
    }
    pos += size;
  }
}

// music-metadata 11.13 loses the WM/Picture attribute's byte offset and
// description boundary. Read picture attributes from the ASF header objects.
async function asfPictures(path: string): Promise<IPicture[] | undefined> {
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(30);
    if (
      (await file.read(header, 0, 30, 0)).bytesRead !== 30 ||
      header.toString("hex", 0, 16) !== asfGuid.header
    )
      return;
    const size = Number(header.readBigUInt64LE(16));
    if (size < 30 || size > 2 * maxBytes || size > (await file.stat()).size)
      return;
    const objects = Buffer.alloc(size - 30);
    if (
      (await file.read(objects, 0, objects.length, 30)).bytesRead !==
      objects.length
    )
      return;
    const pictures: IPicture[] = [];
    function visit(data: Buffer, nested: boolean, count = Infinity) {
      for (let pos = 0; count > 0 && pos + 24 <= data.length; count--) {
        const length = Number(data.readBigUInt64LE(pos + 16));
        if (length < 24 || length > data.length - pos) return;
        const guid = data.toString("hex", pos, pos + 16);
        const body = data.subarray(pos + 24, pos + length);
        if (
          guid === asfGuid.description ||
          guid === asfGuid.metadata ||
          guid === asfGuid.library
        ) {
          asfAttributes(body, guid === asfGuid.description, pictures);
        } else if (!nested && guid === asfGuid.extension && body.length >= 22) {
          const end = 22 + body.readUInt32LE(18);
          if (end <= body.length) visit(body.subarray(22, end), true);
        }
        pos += length;
      }
    }
    visit(objects, false, header.readUInt32LE(24));
    return pictures;
  } finally {
    await file.close();
  }
}

async function firstPicture(pictures: IPicture[]) {
  for (const image of [...pictures].sort((a, b) => rank(a) - rank(b))) {
    const result = await thumbnail(image.data);
    if (result) return result;
  }
  return null;
}

async function embedded(tags: IAudioMetadata) {
  const picture = await firstPicture(tags.common.picture ?? []);
  if (picture) return picture;
  // Older Vorbis and Opus writers stored the raw picture as a base64 COVERART comment.
  for (const tag of tags.native.vorbis ?? []) {
    if (
      tag.id.toUpperCase() !== "COVERART" ||
      typeof tag.value !== "string" ||
      tag.value.length > Math.ceil(maxBytes / 3) * 4
    )
      continue;
    const result = await thumbnail(Buffer.from(tag.value, "base64"));
    if (result) return result;
  }
  return null;
}

export async function readCachedPng(path: string) {
  const bytes = await readFile(path).catch(() => undefined);
  return bytes?.subarray(0, 8).equals(pngSignature) &&
    bytes.subarray(-12).equals(pngEnd)
    ? bytes
    : null;
}
export async function writePng(path: string, bytes: Buffer) {
  await mkdir(dirname(path), { recursive: true });
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, bytes);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true }).catch(() => {});
  }
}

const canonical = (name: string) => name.normalize("NFC").toLowerCase();
const stem = (name: string) => basename(name, extname(name));

export function artworkReader(directory: string) {
  // Re-evaluate the front cover on upgrade: older caches may contain a back cover.
  const embeddedDir = join(directory, "embedded-v3");
  const noEmbedded = new Set<string>();
  const pending = new Map<string, Promise<Buffer | null>>();
  const folders = new Map<
    string,
    { until: number; names: Map<string, string> }
  >();
  const sidecars = new Map<string, { stamp: string; bytes: Buffer }>();

  async function embeddedFor(hash: string, path: string) {
    const cache = join(embeddedDir, hash + ".png");
    const existing = await readCachedPng(cache);
    if (existing) return existing;
    const knownAsf = [".wma", ".asf"].includes(extname(path).toLowerCase());
    let pictures = knownAsf
      ? await asfPictures(path).catch(() => undefined)
      : undefined;
    let bytes: Buffer | null;
    if (pictures) {
      bytes = await firstPicture(pictures);
    } else {
      const tags = await parseFile(path).catch(() => undefined);
      if (!tags) return null;
      if (!knownAsf && tags.native.asf)
        pictures = await asfPictures(path).catch(() => undefined);
      bytes = pictures ? await firstPicture(pictures) : await embedded(tags);
    }
    if (bytes) await writePng(cache, bytes).catch(() => {});
    else noEmbedded.add(hash);
    return bytes;
  }
  async function folderNames(folder: string) {
    const cached = folders.get(folder);
    if (cached && cached.until > Date.now()) return cached.names;
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      () => [],
    );
    const names = new Map(
      entries
        .filter(
          (e) =>
            e.isFile() &&
            sidecarExtensions.includes(extname(e.name).slice(1).toLowerCase()),
        )
        .map((e) => [canonical(e.name), e.name]),
    );
    if (folders.size >= 64) folders.delete(folders.keys().next().value!);
    folders.set(folder, { until: Date.now() + 5000, names });
    return names;
  }
  async function sidecar(path: string, originalName: string) {
    const folder = dirname(path),
      names = await folderNames(folder);
    const candidates = new Set([
      stem(path),
      stem(originalName),
      "cover",
      "folder",
      "front",
      "albumart",
      "album",
    ]);
    for (const base of candidates) {
      for (const ext of sidecarExtensions) {
        const name = names.get(canonical(base + "." + ext));
        if (!name) continue;
        const file = join(folder, name),
          info = await stat(file).catch(() => undefined);
        if (!info?.isFile() || info.size > maxBytes) continue;
        const stamp = info.size + "/" + info.mtimeMs;
        const cached = sidecars.get(file);
        if (cached?.stamp === stamp) return cached.bytes;
        const data = await readFile(file).catch(() => undefined);
        const bytes = data && (await thumbnail(data));
        if (bytes) {
          if (sidecars.size >= 12)
            sidecars.delete(sidecars.keys().next().value!);
          sidecars.set(file, { stamp, bytes });
          return bytes;
        }
      }
    }
    return null;
  }
  return {
    async read(hash: string, path: string, originalName: string) {
      if (!noEmbedded.has(hash)) {
        let read = pending.get(hash);
        if (!read) {
          read = embeddedFor(hash, path).finally(() => pending.delete(hash));
          pending.set(hash, read);
        }
        const bytes = await read;
        if (bytes) return bytes;
      }
      return sidecar(path, originalName);
    },
    rescan() {
      noEmbedded.clear();
      folders.clear();
      sidecars.clear();
    },
  };
}
