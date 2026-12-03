// SPDX-License-Identifier: AGPL-3.0-only
import type { Track } from "./types";

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const rows = (value: unknown) =>
  Array.isArray(value) ? value.filter(object) : [];
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
export type Backup = {
  tracks: Record<string, unknown>[];
  playlists: { name: string; id?: string; tracks: string[] }[];
  artists: string[];
  groups: string[];
  playlistFavourites: string[];
  appearance?: Record<string, unknown>;
  unmatched: number;
};

export function readBackup(raw: unknown, local: Track[]): Backup {
  if (!object(raw)) throw Error("Choose a Nothing Music backup.");
  const base: Backup = {
    tracks: [],
    playlists: [],
    artists: [],
    groups: [],
    playlistFavourites: [],
    unmatched: 0,
  };
  if (
    raw.version === 1 &&
    raw.app === "Nothing Music" &&
    Array.isArray(raw.tracks) &&
    Array.isArray(raw.playlists)
  ) {
    base.tracks = rows(raw.tracks);
    base.artists = strings(raw.artists);
    base.groups = strings(raw.groups);
    base.appearance = object(raw.appearance) ? raw.appearance : undefined;
    base.playlists = rows(raw.playlists).flatMap((p) =>
      typeof p.name === "string"
        ? [
            {
              name: p.name,
              id: typeof p.id === "string" ? p.id : undefined,
              tracks: strings(p.tracks),
            },
          ]
        : [],
    );
    return base;
  }
  const b = raw.backup;
  if (
    raw.version !== 2 ||
    !object(b) ||
    !Array.isArray(b.trackMetadata) ||
    !Array.isArray(b.playlists)
  )
    throw Error("Choose a Nothing Music desktop or Android v2 backup.");
  const byPath = new Map(local.filter((t) => t.path).map((t) => [t.path, t]));
  const byName = new Map<string, Track | null>();
  for (const t of local) {
    const name = t.filename;
    byName.set(name, byName.has(name) ? null : t);
  }
  const resolved = new Map<string, Record<string, unknown>>();
  const missing = new Set<string>();
  function entry(uri: unknown) {
    if (typeof uri !== "string" || !uri) return;
    if (resolved.has(uri)) return resolved.get(uri);
    let path = uri;
    if (path.startsWith("file://")) {
      path = path.slice(7);
      try {
        path = decodeURIComponent(path);
      } catch {}
    }
    const track = byPath.get(path) ?? byName.get(path.split("/").at(-1) ?? "");
    if (!track) {
      missing.add(uri);
      return;
    }
    const match: Record<string, unknown> = { id: uri, hash: track.hash };
    resolved.set(uri, match);
    return match;
  }
  for (const m of rows(b.trackMetadata)) {
    const r = entry(m.uri);
    if (!r) continue;
    Object.assign(r, {
      title: m.name,
      artist: strings(m.artists).join(", "),
      album: object(m.album) ? m.album.name : "",
      genres: strings(m.genres),
      number: m.track,
      year: m.year,
      disc: m.disc,
    });
  }
  for (const p of rows(b.playlists)) {
    if (typeof p.name !== "string") continue;
    const tracks: string[] = [];
    for (const item of rows(p.tracks)) {
      const row = entry(item.uri);
      if (!row) continue;
      if (p.name === "favorites") row.favourite = true;
      else tracks.push(String(row.id));
    }
    if (p.name !== "favorites") base.playlists.push({ name: p.name, tracks });
  }
  if (object(b.favorites)) {
    base.groups = rows(b.favorites.albums).flatMap((a) =>
      typeof a.name === "string" ? ["Albums:" + a.name] : [],
    );
    base.playlistFavourites = strings(b.favorites.playlists);
  }
  base.tracks = [...resolved.values()];
  base.unmatched = missing.size;
  return base;
}
