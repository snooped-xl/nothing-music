// SPDX-License-Identifier: AGPL-3.0-only
import { join } from "node:path";
import { artworkReader, readCachedPng } from "./artwork";
import type { DesktopLibrary } from "./library";

export function libraryArtwork(library: DesktopLibrary, profile: string) {
  const artwork = join(profile, "artwork");
  const reader = artworkReader(artwork);
  library.db.exec(
    "CREATE TABLE IF NOT EXISTS presentation (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  const manual = library.db.prepare(
    "SELECT value FROM presentation WHERE key=?",
  );
  const shared = library.db.prepare(
    "SELECT kind, png FROM shared_track_art JOIN shared_art_images ON image=hash WHERE track=?",
  );
  async function direct(hash: string, path: string, originalName: string) {
    const paired = shared.get(hash);
    if (paired?.kind === "custom") return Buffer.from(paired.png as Uint8Array);
    const local = await reader.read(hash, path, originalName);
    return local ?? (paired ? Buffer.from(paired.png as Uint8Array) : null);
  }
  type Album = NonNullable<ReturnType<DesktopLibrary["albumTracks"]>>;
  // Requests for several artless songs on one album share a single lookup.
  // Keep a donor index, never another track's image in the requesting track's cache.
  let donors = new WeakMap<Album, Promise<{ index: number; until: number }>>();
  let revision = library.artworkRevision;
  async function donor(album: Album) {
    const pending = donors.get(album);
    if (pending) {
      const known = await pending;
      if (known.until > Date.now()) return known.index;
    }
    const result = (async () => {
      for (const [index, t] of album.entries()) {
        if (await direct(t.hash, t.path, t.filename))
          return { index, until: Date.now() + 5000 };
      }
      return { index: -1, until: Date.now() + 5000 };
    })();
    donors.set(album, result);
    try {
      return (await result).index;
    } catch (error) {
      donors.delete(album);
      throw error;
    }
  }
  return {
    async read(
      hash: string,
      path: string,
      originalName: string,
      album: string,
      group?: string,
    ) {
      // Previously the collection picker stored an album title alone. Keep
      // those covers on individual songs only when the album is unambiguous.
      const uniqueAlbum = album && library.uniqueAlbumArtKey(album);
      const keys = [
        group?.startsWith("Albums:") ? "group:" + group : undefined,
        group && !group.startsWith("Albums:") ? group : undefined,
        hash,
        library.albumArtKey(hash),
        uniqueAlbum ? "Albums:" + album : undefined,
        group?.startsWith("Albums:") && !uniqueAlbum ? group : undefined,
      ];
      for (const key of new Set(keys)) {
        if (!key) continue;
        const custom = manual.get("art:" + key)?.value;
        if (typeof custom === "string") {
          const bytes = await readCachedPng(join(artwork, custom));
          if (bytes) return bytes;
        }
      }
      const own = await direct(hash, path, originalName);
      if (own) return own;
      const siblings = library.albumTracks(hash);
      if (!siblings || siblings.length < 2) return null;
      if (revision !== library.artworkRevision) {
        donors = new WeakMap();
        revision = library.artworkRevision;
      }
      const t = siblings[await donor(siblings)];
      return t ? direct(t.hash, t.path, t.filename) : null;
    },
    rescan() {
      reader.rescan();
      donors = new WeakMap();
    },
  };
}
