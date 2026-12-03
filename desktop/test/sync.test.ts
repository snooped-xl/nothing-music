import { execFileSync } from "node:child_process";
// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
  access,
} from "node:fs/promises";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";
import { request } from "node:https";
import { test } from "node:test";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { libraryArtwork } from "../src/library-artwork";
import { thumbnail } from "../src/artwork";
import { DesktopLibrary } from "../src/library";
import { startServer } from "../src/server";
import {
  api,
  emptyLibrary,
  mergeLibrary,
  removalOf,
  revise,
  shuffleWeighted,
  valueOf,
} from "../../mobile/src/modules/library-sync/model";
import type {
  Audio,
  Library,
} from "../../mobile/src/modules/library-sync/model";

function audio(bytes: Buffer, filename: string): Audio {
  return {
    hash: createHash("sha256").update(bytes).digest("hex"),
    filename,
    size: bytes.length,
    title: filename,
    artist: "Test artist",
    album: "",
  };
}

test("concurrent priority edits and stale removal reconcile independently", () => {
  const media = audio(Buffer.from("track"), "track.mp3");
  const id = media.hash;
  const left = emptyLibrary();
  left.tracks[id] = {
    audio: revise(undefined, media, "desktop"),
    priority: revise(undefined, "high", "desktop"),
  };
  const right: Library = JSON.parse(JSON.stringify(left));
  left.tracks[id]!.removal = revise(undefined, "trash", "desktop");
  right.tracks[id]!.priority = revise(undefined, "low", "phone");
  const merged = mergeLibrary(left, right);
  assert.equal(merged.tracks[id]!.priority?.length, 2);
  assert.equal(removalOf(merged.tracks[id]!), "trash");
  const track = merged.tracks[id]!;
  track.priority = revise(track.priority, "medium", "phone");
  track.removal = revise(track.removal, "active", "phone");
  assert.equal(
    valueOf(mergeLibrary(left, merged).tracks[id]!.priority),
    "medium",
  );
  assert.equal(removalOf(mergeLibrary(left, merged).tracks[id]!), "active");
  assert.deepEqual(
    shuffleWeighted(
      [1, 2, 3],
      (n) => n,
      () => 0.5,
    ),
    [3, 2, 1],
  );
});

test("paired LAN merge, HTTP resume, duplicate, restore and two-step deletion", async (context) => {
  const path = await mkdtemp(join(tmpdir(), "nothing-music-"));
  const source = join(path, "source");
  await mkdir(source);
  const original = join(source, "desktop.mp3");
  const seed = Buffer.from("desktop-only music data");
  const phone = execFileSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i",
    "sine=frequency=250:duration=0.3", "-c:a", "libopus", "-f", "webm", "pipe:1"]);
  const remote = audio(phone, "Phone [Extended] 100% #1 — café [yt-video000001].webm");
  const existing = audio(seed, "different-name.mp3");
  await writeFile(original, seed);
  const library = new DesktopLibrary(
    join(path, "library.sqlite"),
    join(path, "downloads"),
  );
  await library.addFolder(source);
  const server = await startServer(library, path, { port: 0, discover: false });
  context.after(async () => {
    server.close();
    library.db.close();
    await rm(path, { recursive: true, force: true });
  });
  const cert = JSON.parse(
    await readFile(join(path, "sync-tls.json"), "utf8"),
  ).cert;
  const code = server.pairing(["127.0.0.1"])[0]?.split(".").at(-1);
  assert.ok(code);
  let token = "";
  function call(
    method: string,
    route: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return new Promise<{
      status: number;
      headers: Record<string, unknown>;
      bytes: Buffer;
      json: any;
    }>((resolve, reject) => {
      const bytes =
        body === undefined
          ? undefined
          : Buffer.isBuffer(body)
            ? body
            : Buffer.from(JSON.stringify(body));
      const req = request(
        {
          hostname: "127.0.0.1",
          port: server.port,
          path: api + route,
          method,
          ca: cert,
          checkServerIdentity: () => undefined,
          headers: {
            ...headers,
            ...(bytes ? { "Content-Length": String(bytes.length) } : {}),
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("error", reject);
          res.on("end", () => {
            const data = Buffer.concat(chunks);
            let json;
            if (String(res.headers["content-type"]).includes("json"))
              json = JSON.parse(data.toString());
            resolve({
              status: res.statusCode!,
              headers: res.headers,
              bytes: data,
              json,
            });
          });
        },
      );
      req.on("error", reject);
      req.end(bytes);
    });
  }
  assert.equal((await call("GET", "/status")).status, 401);
  assert.equal(
    (await call("POST", "/artwork/plan", { items: [] })).status,
    401,
  );
  assert.equal((await call("POST", "/pair", { code: "wrong" })).status, 403);
  token = (await call("POST", "/pair", { code })).json.token;
  assert.equal((await call("POST", "/pair", { code })).status, 403);
  assert.ok(
    (await call("GET", "/status")).json.capabilities.includes("artwork-v1"),
  );
  const client = emptyLibrary();
  client.tracks[existing.hash] = {
    audio: revise(undefined, existing, "phone"),
    favourite: revise(undefined, true, "phone"),
  };
  client.tracks[remote.hash] = { audio: revise(undefined, remote, "phone") };
  const exchange = await call("POST", "/library", client);
  assert.equal(exchange.status, 200);
  assert.equal(Object.keys(exchange.json.library.tracks).length, 2);
  assert.equal(exchange.json.present.length, 1);
  assert.equal(
    valueOf<Audio>(exchange.json.library.tracks[remote.hash].audio)?.filename,
    remote.filename,
  );
  const slice = await call("GET", "/audio/" + existing.hash, undefined, {
    Range: "bytes=8-",
    "If-Range": '"' + existing.hash + '"',
  });
  assert.equal(slice.status, 206);
  assert.deepEqual(slice.bytes, seed.subarray(8));
  assert.equal(
    (await call("HEAD", "/upload/" + remote.hash)).headers["x-offset"],
    "0",
  );
  await mkdir(join(path, "downloads", ".sync-partials"), { recursive: true });
  await writeFile(
    join(path, "downloads", ".sync-partials", remote.hash),
    phone.subarray(0, 6),
  );
  assert.equal(
    (await call("HEAD", "/upload/" + remote.hash)).headers["x-offset"],
    "6",
  );
  assert.equal(
    (
      await call(
        "PUT",
        "/upload/" + remote.hash + "?offset=6",
        phone.subarray(6),
      )
    ).status,
    200,
  );
  const received = library.copy(remote.hash)!;
  assert.equal(basename(received.path), `${remote.hash}-${remote.filename}`);
  assert.deepEqual(await readFile(received.path), phone);
  // The desktop already has both original audio files when an upgraded phone offers covers.
  const art = libraryArtwork(library, path);
  assert.equal(
    await art.read(remote.hash, received.path, remote.filename, ""),
    null,
  );
  const sourceJpeg = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "orange" },
  })
    .jpeg()
    .toBuffer();
  const image = createHash("sha256").update(sourceJpeg).digest("hex");
  const items = [remote.hash, existing.hash].map((track) => ({
    track,
    image,
    kind: "sidecar",
  }));
  const plan = () => call("POST", "/artwork/plan", { items });
  const commit = () => call("POST", "/artwork/commit", { items });
  assert.equal(
    (await call("PUT", "/artwork/" + image, sourceJpeg)).status,
    409,
  );
  assert.deepEqual((await plan()).json.missing, [image]);
  assert.equal((await commit()).status, 409);
  assert.equal(
    (await call("PUT", "/artwork/" + image, Buffer.from("wrong bytes"))).status,
    422,
  );
  assert.deepEqual((await plan()).json.missing, [image]);
  assert.equal(
    (await call("PUT", "/artwork/" + image, sourceJpeg)).status,
    200,
  );
  assert.equal((await commit()).status, 200);
  assert.deepEqual((await plan()).json.missing, []);
  assert.equal((await commit()).status, 200);
  assert.equal(
    (await call("POST", "/artwork/commit", { items: [] })).status,
    200,
  );
  const unsupported = Buffer.from("not an image");
  const invalid = createHash("sha256").update(unsupported).digest("hex");
  const invalidManifest = { items: [{ ...items[0], image: invalid }] };
  assert.equal(
    (await call("POST", "/artwork/plan", invalidManifest)).status,
    200,
  );
  assert.equal(
    (await call("PUT", "/artwork/" + invalid, unsupported)).status,
    422,
  );
  assert.equal(
    (await call("POST", "/artwork/commit", invalidManifest)).status,
    409,
  );
  const expected = await thumbnail(sourceJpeg);
  assert.ok(expected);
  assert.deepEqual(
    await art.read(remote.hash, received.path, remote.filename, ""),
    expected,
  );
  const reopened = new DesktopLibrary(
    join(path, "library.sqlite"),
    join(path, "downloads"),
  );
  try {
    await reopened.scan();
    const savedDownload = reopened.view().tracks.find((track) => track.hash === remote.hash);
    assert.equal(savedDownload?.filename, remote.filename);
    assert.equal(savedDownload?.available, true);
    assert.deepEqual(
      await libraryArtwork(reopened, path).read(
        remote.hash,
        received.path,
        remote.filename,
        "",
      ),
      expected,
    );
  } finally {
    reopened.db.close();
  }
  assert.equal(
    library.db.prepare("SELECT COUNT(*) AS n FROM shared_art_images").get()?.n,
    1,
  );
  assert.equal(
    library.db.prepare("SELECT COUNT(*) AS n FROM shared_track_art").get()?.n,
    2,
  );
  assert.deepEqual(await readFile(received.path), phone);
  library.edit("trash", existing.hash);
  library.edit("restore", existing.hash);
  assert.equal(
    library.view().tracks.find((track) => track.id === existing.hash)
      ?.favourite,
    true,
  );
  library.edit("trash", existing.hash);
  library.edit("delete", existing.hash);
  assert.equal((await call("POST", "/library", client)).status, 200);
  await access(original);
  assert.equal(
    (
      await call("POST", "/commit-deletions", {
        items: [{ id: existing.hash, hash: existing.hash }],
      })
    ).status,
    200,
  );
  await assert.rejects(access(original));
  const retry = await call("POST", "/library", client);
  assert.equal(removalOf(retry.json.library.tracks[existing.hash]), "delete");
  assert.equal((await call("GET", "/audio/" + existing.hash)).status, 404);
});

test("an artless track inherits only from its album and album artist", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "music-album-"));
  const folder = join(root, "music");
  await mkdir(folder);
  const db = new DesktopLibrary(
    join(root, "library.sqlite"),
    join(root, "downloads"),
  );
  context.after(async () => {
    db.db.close();
    await rm(root, { recursive: true, force: true });
  });
  const tracks = ["Donor", "Sibling", "Other artist", "Unknown"].map(
    (title) => {
      const bytes = Buffer.from(title);
      const record = audio(bytes, title + ".mp3");
      return { bytes, record, path: join(folder, record.filename) };
    },
  );
  for (const t of tracks) await writeFile(t.path, t.bytes);
  await db.addFolder(folder);
  for (const [index, t] of tracks.entries()) {
    db.edit("metadata", t.record.hash, {
      album: index === 1 ? " Compilación" : "COMPILACIÓN",
      albumArtist: [
        "Various Artists",
        "Various Artists",
        "Different Artist",
        "",
      ][index],
      artist: "",
    });
  }
  const first = tracks[0]!;
  const sidecar = await sharp({
    create: { width: 13, height: 7, channels: 3, background: "lime" },
  })
    .png()
    .toBuffer();
  const art = libraryArtwork(db, root);
  const cover = (i: number) => {
    const t = tracks[i]!;
    return art.read(t.record.hash, t.path, t.record.filename, "Compilación");
  };
  assert.equal(await cover(1), null);
  await writeFile(join(folder, "Donor.png"), sidecar);
  art.rescan();
  assert.deepEqual(await cover(1), await thumbnail(sidecar));
  assert.equal(await cover(2), null);
  assert.equal(await cover(3), null);
  const legacy = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  await mkdir(join(root, "artwork"), { recursive: true });
  await writeFile(join(root, "artwork", "manual.png"), legacy);
  const insertArt = db.db.prepare(
    "INSERT OR REPLACE INTO presentation VALUES (?,?)",
  );
  insertArt.run("art:Albums:Compilación", "manual.png");
  assert.equal(await cover(2), null);
  const scoped = db.albumArtKey(tracks[2]!.record.hash);
  assert.ok(scoped);
  insertArt.run("art:" + scoped, "manual.png");
  assert.deepEqual(await cover(2), legacy);
  assert.deepEqual(await cover(1), await thumbnail(sidecar));
  db.edit("trash", first.record.hash);
  assert.equal(await cover(1), null);
});
