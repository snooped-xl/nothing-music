// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  lstat,
  mkdir,
  opendir,
  realpath,
  stat,
  unlink,
} from "node:fs/promises";
import { basename, dirname, extname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseFile } from "music-metadata";
import {
  artistKey,
  audioExtension,
  emptyLibrary,
  hasOneAudioVersion,
  mergeLibrary,
  playlistOrder,
  removalOf,
  revise,
  valueOf,
} from "../../mobile/src/modules/library-sync/model";
import type {
  Audio,
  Library,
  Priority,
} from "../../mobile/src/modules/library-sync/model";

type Copy = {
  path: string;
  hash: string;
  size: number;
  mtime: number;
  id: string;
};
type State = {
  device: string;
  library: Library;
  roots: string[];
  copies: Record<string, Copy>;
  trash: Record<string, true>;
  errors: string[];
  syncRequested: boolean;
};
export async function hashFile(path: string) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

async function* walk(path: string): AsyncGenerator<string> {
  for await (const entry of await opendir(path)) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) yield* walk(child);
    if (entry.isFile() && audioExtension(child) && !entry.name.startsWith("."))
      yield child;
  }
}

type AudioDetails = {
  duration: number;
  codec: string;
  sampleRate: number;
  bitrate: number;
  channels: number;
  bits: number;
  trackGain: number | null;
  albumGain: number | null;
  peak: number | null;
  genres: string[];
  artistNames: string[];
  albumArtist: string;
  year: number | null;
  number: number | null;
  disc: number | null;
};
type AlbumTrack = { hash: string; path: string; filename: string };
type LocalEdit = Partial<Pick<Audio, "title" | "artist" | "album">> & {
  genres?: string[];
  hidden?: boolean;
  albumArtist?: string;
  number?: number | null;
  disc?: number | null;
  year?: number | null;
};
export class DesktopLibrary {
  artworkRevision = 0;
  private albumIndex?: {
    byHash: Map<string, { key: string; tracks: AlbumTrack[] }>;
    byTitle: Map<string, string | null>;
  };
  private details = new Map<string, AudioDetails>();
  private edits = new Map<string, LocalEdit>();
  private async readTags(path: string, hash: string) {
    const tags = await parseFile(path, { skipCovers: true }).catch(
      () => undefined,
    );
    const f = tags?.format,
      c = tags?.common;
    const details: AudioDetails = {
      duration: f?.duration ?? 0,
      codec: f?.codec ?? extname(path).slice(1).toUpperCase(),
      sampleRate: f?.sampleRate ?? 0,
      bitrate: f?.bitrate ?? 0,
      channels: f?.numberOfChannels ?? 0,
      trackGain: c?.replaygain_track_gain?.dB ?? null,
      albumGain: c?.replaygain_album_gain?.dB ?? null,
      peak: c?.replaygain_track_peak?.ratio ?? null,
      bits: f?.bitsPerSample ?? 0,
      genres: c?.genre ?? [],
      artistNames: c?.artists ?? [],
      albumArtist: c?.albumartist ?? "",
      year: c?.year ?? null,
      number: c?.track.no ?? null,
      disc: c?.disk.no ?? null,
    };
    this.details.set(hash, details);
    this.db
      .prepare("INSERT OR REPLACE INTO media_details VALUES (?, ?)")
      .run(hash, JSON.stringify(details));
    return tags;
  }

  db: DatabaseSync;
  state: State;
  scanning: Promise<void> | undefined;
  constructor(
    path: string,
    public downloads: string,
  ) {
    this.db = new DatabaseSync(path);
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)",
    );
    const row = this.db.prepare("SELECT data FROM app_state WHERE id=1").get();
    this.state = row
      ? JSON.parse(String(row.data))
      : {
          device: randomUUID(),
          library: emptyLibrary(),
          roots: [],
          copies: {},
          trash: {},
          errors: [],
          syncRequested: false,
        };
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS media_details (hash TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS local_track_edits (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
    );
    for (const row of this.db.prepare("SELECT * FROM media_details").all())
      this.details.set(String(row.hash), JSON.parse(String(row.data)));
    for (const row of this.db.prepare("SELECT * FROM local_track_edits").all())
      this.edits.set(String(row.id), JSON.parse(String(row.data)));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS shared_art_images (
        hash TEXT PRIMARY KEY, png BLOB NOT NULL, uploaded INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shared_track_art (
        track TEXT PRIMARY KEY, image TEXT NOT NULL REFERENCES shared_art_images(hash),
        kind TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS shared_track_image ON shared_track_art(image);
      DELETE FROM shared_art_images WHERE uploaded < unixepoch() - 604800
        AND NOT EXISTS (SELECT 1 FROM shared_track_art WHERE image = shared_art_images.hash);
    `);
    this.save();
  }
  save() {
    this.albumIndex = undefined;
    this.db
      .prepare(
        "INSERT INTO app_state VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      )
      .run(JSON.stringify(this.state));
  }
  async addFolder(folder: string) {
    const path = await realpath(folder);
    if (!this.state.roots.includes(path) && path !== this.downloads) {
      this.state.roots.push(path);
      this.save();
    }
    return this.scan();
  }
  async scan() {
    if (this.scanning) return this.scanning;
    this.scanning = this.scanFolders().finally(() => {
      this.scanning = undefined;
    });
    return this.scanning;
  }
  private async scanFolders() {
    await mkdir(this.downloads, { recursive: true });
    const found = new Set<string>();
    const errors: string[] = [];
    const old = this.state.copies;
    const known = new Map(
      Object.entries(this.state.library.tracks).flatMap(([id, row]) =>
        row.audio.map(({ value }) => [value.hash, id] as const),
      ),
    );
    for (const root of [...this.state.roots, this.downloads]) {
      try {
        for await (const path of walk(root)) {
          try {
            const info = await stat(path);
            if (info.size === 0) continue;
            if (
              old[path]?.mtime === info.mtimeMs &&
              old[path]?.size === info.size
            ) {
              if (!this.details.has(old[path]!.hash))
                await this.readTags(path, old[path]!.hash);
              found.add(path);
              continue;
            }
            const hash = await hashFile(path);
            const after = await stat(path);
            if (info.size !== after.size || info.mtimeMs !== after.mtimeMs)
              continue;
            const id = known.get(hash) ?? old[path]?.id ?? hash;
            const existing = this.state.library.tracks[id];
            const tags =
              !this.details.has(hash) || !known.has(hash)
                ? await this.readTags(path, hash)
                : undefined;
            if (!known.has(hash)) {
              const audio: Audio = {
                hash,
                size: info.size,
                filename: basename(path).slice(-512),
                title: (
                  tags?.common.title ?? basename(path, extname(path))
                ).slice(0, 1024),
                artist: (
                  tags?.common.artist ??
                  tags?.common.artists?.join(", ") ??
                  ""
                ).slice(0, 1024),
                album: (tags?.common.album ?? "").slice(0, 1024),
              };
              if (existing)
                existing.audio = revise(
                  existing.audio,
                  audio,
                  this.state.device,
                );
              else
                this.state.library.tracks[id] = {
                  audio: revise(undefined, audio, this.state.device),
                };
              known.set(hash, id);
            }
            old[path] = {
              path,
              hash,
              size: info.size,
              mtime: info.mtimeMs,
              id,
            };
            found.add(path);
          } catch (error) {
            errors.push(`${basename(path)} — ${String(error)}`);
          }
        }
      } catch (error) {
        errors.push(`${root} — ${String(error)}`);
      }
    }
    this.available = found;
    this.state.errors = errors.slice(0, 12);
    this.save();
  }
  private available = new Set<string>();
  present() {
    return Array.from(
      new Set(
        Object.values(this.state.copies)
          .filter((copy) => this.available.has(copy.path))
          .map((copy) => copy.hash),
      ),
    );
  }
  copy(hash: string) {
    return Object.values(this.state.copies).find(
      (copy) => copy.hash === hash && this.available.has(copy.path),
    );
  }
  async readableCopy(hash: string) {
    for (const copy of Object.values(this.state.copies)) {
      if (copy.hash !== hash || !this.available.has(copy.path)) continue;
      const info = await lstat(copy.path).catch(() => undefined);
      if (
        !info?.isFile() ||
        info.size !== copy.size ||
        info.mtimeMs !== copy.mtime
      )
        continue;
      if ((await realpath(copy.path).catch(() => undefined)) === copy.path)
        return copy;
    }
  }
  audio(hash: string, allowTrashed = false) {
    for (const [id, track] of Object.entries(this.state.library.tracks)) {
      const removal = removalOf(track);
      if (removal === "delete" || (!allowTrashed && removal === "trash"))
        continue;
      const version = track.audio.find(({ value }) => value.hash === hash);
      if (version)
        return {
          id,
          audio: version.value,
          displayAlbum: this.edits.get(id)?.album ?? version.value.album,
        };
    }
  }
  private albums() {
    if (this.albumIndex) return this.albumIndex;
    const byTitle = new Map<string, string | null>();
    const byHash = new Map<string, { key: string; tracks: AlbumTrack[] }>();
    const groups = new Map<string, AlbumTrack[]>();
    for (const t of this.view().tracks) {
      if (t.trash || t.hidden) continue;
      const album = artistKey(t.album);
      if (!album || album === "<unknown>" || album === "unknown album")
        continue;
      const artist = artistKey(t.albumArtist?.trim() || t.artist);
      const key =
        artist && artist !== "<unknown>" && artist !== "unknown artist"
          ? "Album:" + JSON.stringify([album, artist])
          : null;
      if (!byTitle.has(album)) byTitle.set(album, key);
      else if (byTitle.get(album) !== key) byTitle.set(album, null);
      if (!key) continue;
      let tracks = groups.get(key);
      if (!tracks) {
        tracks = [];
        groups.set(key, tracks);
      }
      if (t.path)
        tracks.push({ hash: t.hash, path: t.path, filename: t.filename });
      byHash.set(t.hash, { key, tracks });
    }
    this.albumIndex = { byHash, byTitle };
    return this.albumIndex;
  }
  albumTracks(hash: string) {
    return this.albums().byHash.get(hash)?.tracks;
  }
  albumArtKey(hash: string) {
    return this.albums().byHash.get(hash)?.key;
  }
  uniqueAlbumArtKey(title: string) {
    return this.albums().byTitle.get(artistKey(title));
  }
  async addDownload(path: string, id: string, hash: string) {
    const info = await stat(path);
    this.state.copies[path] = {
      path,
      id,
      hash,
      size: info.size,
      mtime: info.mtimeMs,
    };
    this.available.add(path);
    this.artworkRevision = Date.now();
    if (!this.details.has(hash)) await this.readTags(path, hash);
    this.save();
  }
  merge(remote: Library) {
    this.state.library = mergeLibrary(this.state.library, remote);
    this.save();
  }
  async applyDeletions(approved: Map<string, string>) {
    const pending: string[] = [];
    for (const [id, track] of Object.entries(this.state.library.tracks)) {
      if (removalOf(track) !== "delete") continue;
      const hash = valueOf(track.audio)!.hash;
      if (approved.get(id) !== hash) continue;
      for (const copy of Object.values(this.state.copies)) {
        if (copy.id !== id && copy.hash !== hash) continue;
        try {
          const resolved = await realpath(copy.path);
          const roots = [...this.state.roots, this.downloads];
          const inside = roots.some((root) => {
            const child = relative(root, resolved);
            return (
              !!child &&
              child !== ".." &&
              !child.startsWith(
                ".." + (process.platform === "win32" ? "\\" : "/"),
              )
            );
          });
          if (
            resolved !== copy.path ||
            !inside ||
            copy.hash !== hash ||
            (await hashFile(resolved)) !== hash
          ) {
            pending.push(
              `${basename(copy.path)} — file changed or moved. Review it before deletion.`,
            );
            continue;
          }
          await unlink(resolved);
          delete this.state.copies[copy.path];
          this.available.delete(copy.path);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            pending.push(`${basename(copy.path)} — ${String(error)}`);
          }
        }
      }
      delete this.state.trash[id];
      this.save();
    }
    return pending;
  }
  view() {
    const { library, roots, errors, syncRequested } = this.state;
    const local = new Map<string, Copy>();
    for (const path of this.available) {
      const copy = this.state.copies[path];
      if (copy && !local.has(copy.hash)) local.set(copy.hash, copy);
    }
    return {
      artworkRevision: this.artworkRevision,
      scanning: !!this.scanning,
      roots,
      errors,
      syncRequested,
      downloads: this.downloads,
      artists: Object.keys(library.artists).filter((name) =>
        valueOf(library.artists[name]),
      ),
      tracks: Object.entries(library.tracks).flatMap(([id, track]) => {
        const audio = valueOf(track.audio);
        const removal = removalOf(track);
        if (!audio || removal === "delete") return [];
        return [
          {
            id,
            ...audio,
            ...this.details.get(audio.hash),
            ...this.edits.get(id),
            path: local.get(audio.hash)?.path ?? "",
            folder: local.has(audio.hash)
              ? dirname(local.get(audio.hash)!.path)
              : "",
            modified: local.get(audio.hash)?.mtime ?? 0,
            favourite: !!valueOf(track.favourite),
            priority: valueOf(track.priority) ?? null,
            available: local.has(audio.hash),
            trash: removal === "trash",
            removal,
            priorityConflict:
              !!track.priority &&
              new Set(track.priority.map((r) => r.value)).size > 1,
          },
        ];
      }),
      playlists: Object.entries(library.playlists).flatMap(([id, playlist]) =>
        valueOf(playlist.removed)
          ? []
          : [
              {
                id,
                name: valueOf(playlist.name) ?? "Playlist",
                tracks: playlistOrder(playlist),
                orderConflict: (playlist.order?.length ?? 0) > 1,
              },
            ],
      ),
    };
  }
  edit(action: string, id: string, input?: unknown) {
    const { library, device, trash } = this.state;
    const track = library.tracks[id];
    const list = library.playlists[id];
    switch (action) {
      case "bulk": {
        if (!input || typeof input !== "object") break;
        const { ids, value, playlist } = input as {
          ids?: unknown;
          value?: unknown;
          playlist?: unknown;
        };
        if (!Array.isArray(ids)) break;
        const selected = [
          ...new Set(
            ids.filter(
              (k): k is string =>
                typeof k === "string" && Object.hasOwn(library.tracks, k),
            ),
          ),
        ];
        if (id === "favourite" && typeof value === "boolean") {
          for (const key of selected) {
            const item = library.tracks[key];
            if (!!valueOf(item.favourite) !== value)
              item.favourite = revise(item.favourite, value, device);
          }
        } else if (id === "hide") {
          for (const key of selected) {
            const edit = { ...this.edits.get(key), hidden: true };
            this.edits.set(key, edit);
            this.db
              .prepare("INSERT OR REPLACE INTO local_track_edits VALUES (?,?)")
              .run(key, JSON.stringify(edit));
          }
        } else if (
          id === "playlist" &&
          typeof playlist === "string" &&
          Object.hasOwn(library.playlists, playlist) &&
          typeof value === "boolean"
        ) {
          const target = library.playlists[playlist];
          const order = new Set(playlistOrder(target));
          for (const key of selected) {
            if (order.has(key) === value) continue;
            target.tracks[key] = revise(target.tracks[key], value, device);
            if (value) order.add(key);
            else order.delete(key);
          }
          target.order = revise(target.order, [...order], device);
        }
        break;
      }
      case "reset-metadata": {
        if (!track) break;
        const hidden = this.edits.get(id)?.hidden;
        this.edits.set(id, { hidden });
        this.db
          .prepare("INSERT OR REPLACE INTO local_track_edits VALUES (?,?)")
          .run(id, JSON.stringify({ hidden }));
        break;
      }
      case "metadata":
      case "hide": {
        if (!track) break;
        const edit = { ...this.edits.get(id) };
        if (action === "hide") edit.hidden = input === true;
        else if (input && typeof input === "object") {
          for (const key of [
            "title",
            "artist",
            "album",
            "albumArtist",
          ] as const) {
            const val = (input as Record<string, unknown>)[key];
            if (typeof val === "string" && (key !== "title" || val.trim()))
              edit[key] = val.trim().slice(0, 1024);
          }
          for (const key of ["year", "number", "disc"] as const) {
            const value = (input as Record<string, unknown>)[key];
            if (
              value === null ||
              (typeof value === "number" &&
                Number.isInteger(value) &&
                value >= 0 &&
                value < 100000)
            )
              edit[key] = value;
          }
          const genre = (input as Record<string, unknown>).genres;
          if (Array.isArray(genre))
            edit.genres = genre
              .filter((v): v is string => typeof v === "string")
              .slice(0, 32);
        }
        this.edits.set(id, edit);
        this.db
          .prepare("INSERT OR REPLACE INTO local_track_edits VALUES (?, ?)")
          .run(id, JSON.stringify(edit));
        break;
      }
      case "favourite":
        if (track && typeof input === "boolean")
          track.favourite = revise(track.favourite, input, device);
        break;
      case "priority":
        if (
          track &&
          (input === null ||
            input === "low" ||
            input === "medium" ||
            input === "high")
        ) {
          track.priority = revise(
            track.priority,
            input as Priority | null,
            device,
          );
        }
        break;
      case "artist": {
        const artist = artistKey(id);
        if (
          artist &&
          !["constructor", "__proto__", "prototype"].includes(artist)
        ) {
          library.artists[artist] = revise(
            library.artists[artist],
            !!input,
            device,
          );
        }
        break;
      }
      case "trash":
        if (track && removalOf(track) !== "delete") {
          trash[id] = true;
          track.removal = revise(track.removal, "trash", device);
        }
        break;
      case "restore":
        if (track && removalOf(track) !== "delete") {
          delete trash[id];
          track.removal = revise(track.removal, "active", device);
        }
        break;
      case "delete":
        if (
          track &&
          removalOf(track) === "trash" &&
          hasOneAudioVersion(track)
        ) {
          track.purge = revise(track.purge, track.audio[0]!.value.hash, device);
          track.removal = revise(track.removal, "delete", device);
        }
        break;
      case "create-playlist":
        if (id.trim())
          library.playlists[randomUUID()] = {
            name: revise(undefined, id.trim().slice(0, 120), device),
            tracks: {},
          };
        break;
      case "rename-playlist":
        if (list && typeof input === "string" && input.trim())
          list.name = revise(list.name, input.trim().slice(0, 120), device);
        break;
      case "delete-playlist":
        if (list) list.removed = revise(list.removed, true, device);
        break;
      case "playlist-track":
        if (
          list &&
          typeof input === "string" &&
          Object.hasOwn(library.tracks, input)
        ) {
          const active = !valueOf(list.tracks[input]);
          const order = playlistOrder(list);
          list.tracks[input] = revise(list.tracks[input], active, device);
          list.order = revise(
            list.order,
            active
              ? [...order, input]
              : order.filter((entry) => entry !== input),
            device,
          );
        }
        break;
      case "playlist-order":
        if (list && Array.isArray(input)) {
          const existing = playlistOrder(list);
          const next = [
            ...new Set(input.filter((item) => existing.includes(item))),
          ];
          if (next.length === existing.length)
            list.order = revise(list.order, next, device);
        }
        break;
      default:
        throw new Error("Unknown library action.");
    }
    this.save();
    return this.view();
  }
}
