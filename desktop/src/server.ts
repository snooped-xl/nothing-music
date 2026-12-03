// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { createSocket } from "node:dgram";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import selfsigned from "selfsigned";
import {
  api,
  discoveryPort,
  isHash,
  parseLibrary,
  removalOf,
  valueOf,
  safeFilename,
  syncService,
  syncVersion,
} from "../../mobile/src/modules/library-sync/model";
import { DesktopLibrary, hashFile } from "./library";
import { thumbnail } from "./artwork";

export const syncPort = 53328;
const maxManifest = 48 * 1024 * 1024;
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const randomToken = () => randomBytes(24).toString("hex");
const fileSize = async (path: string) =>
  (await stat(path).catch(() => undefined))?.size ?? 0;

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
async function readBytes(req: IncomingMessage, limit: number) {
  const bytes: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error("Sync request exceeds the size limit.");
    bytes.push(chunk);
  }
  return Buffer.concat(bytes);
}
async function readJson(req: IncomingMessage, limit = maxManifest) {
  return JSON.parse((await readBytes(req, limit)).toString("utf8"));
}

export async function startServer(
  library: DesktopLibrary,
  profile: string,
  options: { port?: number; discover?: boolean } = {},
) {
  const certPath = join(profile, "sync-tls.json");
  const tokensPath = join(profile, "sync-peers.json");
  let certificate: { cert: string; private: string };
  try {
    certificate = JSON.parse(await readFile(certPath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    certificate = await selfsigned.generate(
      [{ name: "commonName", value: "Nothing Music Sync" }],
      {
        keySize: 2048,
        algorithm: "sha256",
        notAfterDate: new Date(Date.now() + 5 * 365 * 86400_000),
      },
    );
    await writeFile(certPath, JSON.stringify(certificate), {
      mode: 0o600,
      flag: "wx",
    });
  }
  await chmod(certPath, 0o600);
  const fingerprint = new X509Certificate(certificate.cert).fingerprint256
    .replaceAll(":", "")
    .toLowerCase();
  const saved = await readFile(tokensPath, "utf8").catch((err) => {
    if (err.code === "ENOENT") return "[]";
    throw err;
  });
  const tokens = new Set<string>(JSON.parse(saved));
  let invite: { token: string; expires: number } | undefined;
  const partials = join(library.downloads, ".sync-partials");
  await mkdir(partials, { recursive: true });
  const uploading = new Set<string>();
  const artOffers = new Map<string, Set<string>>();
  const maxArtwork = 4 * 1024 * 1024;
  const hasImage = library.db.prepare(
    "SELECT 1 FROM shared_art_images WHERE hash=?",
  );
  const insertImage = library.db.prepare(
    "INSERT OR IGNORE INTO shared_art_images (hash,png,uploaded) VALUES (?,?,unixepoch())",
  );
  const linkImage = library.db.prepare(`
    INSERT INTO shared_track_art (track,image,kind) VALUES (?,?,?)
    ON CONFLICT(track) DO UPDATE SET image=excluded.image, kind=excluded.kind
    WHERE image<>excluded.image OR kind<>excluded.kind
  `);
  let lastSync: number | undefined;
  let lastError: string | undefined;

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "https://music.invalid");
    const path = url.pathname;
    if (!path.startsWith(api + "/"))
      return json(res, { error: "Unknown service." }, 404);
    if (path === api + "/pair" && req.method === "POST") {
      if (!invite || Date.now() > invite.expires)
        return json(res, { error: "Pairing code expired." }, 403);
      if (Number(req.headers["content-length"] ?? 0) > 1024)
        return json(res, { error: "Invalid code." }, 400);
      const { code } = await readJson(req, 1024);
      if (!invite || invite.token !== code || Date.now() > invite.expires)
        return json(res, { error: "Pairing code rejected." }, 403);
      invite = undefined;
      const token = randomToken();
      tokens.add(digest(token));
      await saveTokens();
      return json(res, { token, service: syncService, version: syncVersion });
    }
    const auth = req.headers.authorization?.match(
      /^Bearer ([a-f0-9]{48})$/,
    )?.[1];
    if (!auth || !tokens.has(digest(auth)))
      return json(res, { error: "Pair this device first." }, 401);
    if (path === api + "/status" && req.method === "GET") {
      return json(res, {
        requested: library.state.syncRequested,
        capabilities: ["artwork-v1"],
        service: syncService,
        version: syncVersion,
      });
    }
    if (path === api + "/library" && req.method === "POST") {
      const remote = parseLibrary(await readJson(req));
      await library.scan();
      library.merge(remote);
      return json(res, {
        library: library.state.library,
        present: library.present(),
      });
    }
    const artPlan = path === api + "/artwork/plan";
    if (
      (artPlan || path === api + "/artwork/commit") &&
      req.method === "POST"
    ) {
      const { items } = await readJson(req, 128 * 1024);
      if (
        !Array.isArray(items) ||
        items.length > 512 ||
        items.some(
          (item) =>
            !item ||
            !isHash(item.track) ||
            !isHash(item.image) ||
            !["custom", "sidecar", "album"].includes(item.kind),
        ) ||
        new Set(items.map((item) => item.track)).size !== items.length
      )
        return json(res, { error: "Invalid artwork manifest." }, 400);
      const active = new Set(
        Object.values(library.state.library.tracks)
          .filter((t) => removalOf(t) === "active")
          .flatMap((t) => t.audio.map((a) => a.value.hash)),
      );
      if (items.some((item) => !active.has(item.track)))
        return json(
          res,
          { error: "An artwork track changed. Retry sync." },
          409,
        );
      const images = new Set<string>(items.map((item) => item.image));
      const missing = [...images].filter((hash) => !hasImage.get(hash));
      if (artPlan) {
        artOffers.set(auth, new Set(missing));
        return json(res, { missing });
      }
      if (missing.length)
        return json(res, { error: "Artwork is missing. Retry sync." }, 409);
      library.db.exec("BEGIN");
      let changed = false;
      try {
        for (const { track, image, kind } of items) {
          if (linkImage.run(track, image, kind).changes) changed = true;
        }
        library.db.exec("COMMIT");
      } catch (error) {
        library.db.exec("ROLLBACK");
        throw error;
      }
      if (changed) library.artworkRevision = Date.now();
      return json(res, { ok: true });
    }
    const artUpload = /^\/artwork\/([a-f0-9]{64})$/.exec(
      path.slice(api.length),
    );
    if (artUpload && req.method === "PUT") {
      const hash = artUpload[1]!;
      if (hasImage.get(hash)) return json(res, { ok: true });
      if (!artOffers.get(auth)?.has(hash))
        return json(res, { error: "Plan this artwork transfer first." }, 409);
      if (Number(req.headers["content-length"] ?? 0) > maxArtwork)
        return json(res, { error: "Artwork exceeds 4 MiB." }, 413);
      const bytes = await readBytes(req, maxArtwork);
      if (createHash("sha256").update(bytes).digest("hex") !== hash)
        return json(res, { error: "Artwork verification failed." }, 422);
      const png = await thumbnail(bytes);
      if (!png)
        return json(res, { error: "The artwork could not be decoded." }, 422);
      insertImage.run(hash, png);
      return json(res, { ok: true });
    }
    if (path === api + "/commit-deletions" && req.method === "POST") {
      const { items } = await readJson(req);
      if (
        !Array.isArray(items) ||
        items.some(
          (item) => !item || typeof item.id !== "string" || !isHash(item.hash),
        )
      ) {
        return json(res, { error: "Invalid deletion acknowledgement." }, 400);
      }
      const allowed = new Map<string, string>();
      for (const { id, hash } of items) {
        const track = Object.hasOwn(library.state.library.tracks, id)
          ? library.state.library.tracks[id]
          : undefined;
        if (
          track &&
          removalOf(track) === "delete" &&
          valueOf(track.audio)?.hash === hash
        )
          allowed.set(id, hash);
      }
      const pending = await library.applyDeletions(allowed);
      return json(res, { accepted: [...allowed.keys()], pending });
    }
    if (path === api + "/complete" && req.method === "POST") {
      const { pending } = await readJson(req);
      library.state.syncRequested = false;
      library.save();
      lastSync = Date.now();
      lastError =
        typeof pending === "string" && pending
          ? pending.slice(0, 500)
          : undefined;
      return json(res, { ok: true });
    }
    const match = /^\/(audio|upload)\/([a-f0-9]{64})$/.exec(
      path.slice(api.length),
    );
    if (!match || !isHash(match[2]))
      return json(res, { error: "Unknown transfer." }, 404);
    const [, kind, hash] = match as unknown as [string, string, string];
    const version = library.audio(hash);
    if (!version)
      return json(res, { error: "This audio is unavailable." }, 404);
    if (kind === "audio" && req.method === "GET") {
      const copy = await library.readableCopy(hash);
      if (!copy || copy.size !== version.audio.size)
        return json(
          res,
          { error: "The source changed. Rescan your library." },
          409,
        );
      const range =
        req.headers.range &&
        (!req.headers["if-range"] || req.headers["if-range"] === `"${hash}"`)
          ? /^bytes=(\d+)-$/.exec(req.headers.range)
          : null;
      const offset = range ? Number(range[1]) : 0;
      if (!Number.isSafeInteger(offset) || offset >= copy.size) {
        res.writeHead(416, { "Content-Range": `bytes */${copy.size}` });
        return res.end();
      }
      res.writeHead(range ? 206 : 200, {
        "Content-Length": copy.size - offset,
        "Content-Type": "application/octet-stream",
        "Accept-Ranges": "bytes",
        ETag: `"${hash}"`,
        ...(range
          ? { "Content-Range": `bytes ${offset}-${copy.size - 1}/${copy.size}` }
          : {}),
      });
      await pipeline(createReadStream(copy.path, { start: offset }), res);
      return;
    }
    if (kind !== "upload")
      return json(res, { error: "Unsupported transfer operation." }, 405);
    const part = join(partials, hash);
    const existing = await library.readableCopy(hash);
    const offset = existing ? version.audio.size : await fileSize(part);
    if (req.method === "HEAD") {
      res.writeHead(200, { "X-Offset": offset });
      return res.end();
    }
    if (req.method !== "PUT")
      return json(res, { error: "Unsupported transfer operation." }, 405);
    if (uploading.has(hash))
      return json(res, { error: "An upload is already active." }, 409);
    const start = Number(url.searchParams.get("offset") ?? "-1");
    const count = Number(req.headers["content-length"]);
    if (existing) return json(res, { ok: true });
    if (
      start !== offset ||
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count !== version.audio.size - offset
    ) {
      return json(
        res,
        { error: "The upload offset changed. Retry sync." },
        409,
      );
    }
    uploading.add(hash);
    try {
      let remaining = count;
      const limit = new Transform({
        transform(chunk, _encoding, callback) {
          remaining -= chunk.length;
          callback(
            remaining < 0
              ? new Error("Upload exceeded its declared length.")
              : null,
            chunk,
          );
        },
      });
      await pipeline(
        req,
        limit,
        createWriteStream(part, { flags: "a", mode: 0o600 }),
      );
      if (
        remaining !== 0 ||
        (await fileSize(part)) !== version.audio.size ||
        (await hashFile(part)) !== hash
      ) {
        await unlink(part);
        return json(
          res,
          { error: "Audio verification failed. Retry sync." },
          422,
        );
      }
      if (!library.audio(hash)) {
        await unlink(part);
        return json(res, { error: "The track changed during transfer." }, 409);
      }
      const destination = join(
        library.downloads,
        `${hash}-${safeFilename(version.audio.filename)}`,
      );
      const destinationSize = await fileSize(destination);
      if (destinationSize && (await hashFile(destination)) !== hash) {
        return json(
          res,
          { error: "A different file occupies the sync destination." },
          409,
        );
      }
      if (destinationSize) await unlink(part);
      else await rename(part, destination);
      await library.addDownload(destination, version.id, hash);
      return json(res, { ok: true });
    } finally {
      uploading.delete(hash);
    }
  }
  async function saveTokens() {
    const temp = tokensPath + ".tmp";
    await writeFile(temp, JSON.stringify([...tokens]), { mode: 0o600 });
    await rename(temp, tokensPath);
  }
  const server = createServer(
    { key: certificate.private, cert: certificate.cert, minVersion: "TLSv1.2" },
    (req, res) => {
      void handle(req, res).catch((error) => {
        lastError = error instanceof Error ? error.message : "Sync failed.";
        if (!res.destroyed && !res.headersSent)
          json(
            res,
            { error: "Sync failed. Check the desktop sync status." },
            400,
          );
        else res.destroy();
      });
    },
  );
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? syncPort, "0.0.0.0", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const boundPort = (server.address() as { port: number }).port;
  const discovery =
    options.discover === false ? undefined : createSocket("udp4");
  discovery?.on("error", (error) => {
    lastError = "Discovery — " + error.message;
    discovery.close();
  });
  discovery?.on("message", (message, from) => {
    if (message.toString() === syncService + "?" + syncVersion) {
      discovery.send(
        JSON.stringify({
          service: syncService,
          version: syncVersion,
          fingerprint,
          port: boundPort,
        }),
        from.port,
        from.address,
      );
    }
  });
  discovery?.bind(discoveryPort);
  return {
    port: boundPort,
    fingerprint,
    pairing(addresses?: string[]) {
      invite = { token: randomToken(), expires: Date.now() + 10 * 60_000 };
      const hosts =
        addresses ??
        Object.values(networkInterfaces())
          .flatMap((items) => items ?? [])
          .filter(({ family, internal }) => family === "IPv4" && !internal)
          .map(({ address }) => address);
      return hosts.map(
        (address) =>
          `https://${address}:${boundPort}#${fingerprint}.${invite!.token}`,
      );
    },
    status() {
      return {
        paired: tokens.size,
        lastSync,
        lastError,
        requested: library.state.syncRequested,
      };
    },
    async revoke() {
      tokens.clear();
      artOffers.clear();
      invite = undefined;
      await saveTokens();
    },
    close() {
      server.closeAllConnections();
      server.close();
      try {
        discovery?.close();
      } catch {}
    },
  };
}
