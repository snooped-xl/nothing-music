// SPDX-License-Identifier: AGPL-3.0-only

import { createId } from "@paralleldrive/cuid2";
import { useSyncExternalStore } from "react";
import { expoSQLiteDB } from "~/db";
import {
  artistKey,
  emptyLibrary,
  hasOneAudioVersion,
  priorityWeight,
  removalOf,
  revise,
  valueOf,
} from "./model";
import type { Library, Priority, Removal } from "./model";

export type IndexedCopy = {
  id: string;
  uri: string;
  size: number;
  mtime: number;
  hash: string;
};
type State = {
  device: string;
  library: Library;
  copies: Record<string, IndexedCopy>;
  tags: Record<string, Priority | null>;
  trash: Record<string, true>;
  playlistNames: Record<string, string>;
  projectedPlaylists: Record<string, string[]>;
  priorityShuffle: boolean;
  deletionErrors: Record<string, string>;
};

const sqlite = expoSQLiteDB;
sqlite.execSync(`
  CREATE TABLE IF NOT EXISTS music_sync_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS music_sync_unavailable (local_id TEXT PRIMARY KEY, reason TEXT NOT NULL);
`);
const stored = sqlite.getFirstSync<{ data: string }>(
  "SELECT data FROM music_sync_state WHERE id=1",
);
export const syncState: State = stored
  ? JSON.parse(stored.data)
  : {
      device: createId(),
      library: emptyLibrary(),
      copies: {},
      tags: {},
      trash: {},
      playlistNames: {},
      projectedPlaylists: {},
      priorityShuffle: true,
      deletionErrors: {},
    };
syncState.deletionErrors ??= {};
const listeners = new Set<() => void>();
let revision = 0;
const recent: string[] = [];

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function useSyncState() {
  useSyncExternalStore(
    subscribe,
    () => revision,
    () => revision,
  );
  return syncState;
}
export function saveSyncState() {
  sqlite.runSync(
    "INSERT INTO music_sync_state VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
    JSON.stringify(syncState),
  );
  revision += 1;
  listeners.forEach((listener) => listener());
}
export function maskLocalTrack(
  id: string,
  hidden: boolean,
  reason = "excluded",
) {
  if (hidden)
    sqlite.runSync(
      reason === "missing"
        ? "INSERT OR IGNORE INTO music_sync_unavailable VALUES (?, ?)"
        : "INSERT OR REPLACE INTO music_sync_unavailable VALUES (?, ?)",
      id,
      reason,
    );
  else
    sqlite.runSync("DELETE FROM music_sync_unavailable WHERE local_id=?", id);
}
export function preserveUnavailable(ids: string[]) {
  return ids.filter((id) => {
    if (!Object.hasOwn(syncState.copies, id) && !syncState.trash[id])
      return false;
    maskLocalTrack(id, true, "missing");
    return true;
  });
}
export function noteAvailable(ids: string[]) {
  for (const id of ids)
    sqlite.runSync(
      "DELETE FROM music_sync_unavailable WHERE local_id=? AND reason='missing'",
      id,
    );
}
export function notePlaylistRename(from: string, to: string) {
  const id = Object.keys(syncState.playlistNames).find(
    (key) => syncState.playlistNames[key] === from,
  );
  if (id) {
    syncState.playlistNames[id] = to;
    syncState.library.playlists[id]!.name = revise(
      syncState.library.playlists[id]!.name,
      to,
      syncState.device,
    );
    saveSyncState();
  }
}
export function setPriorityMode(enabled: boolean) {
  syncState.priorityShuffle = enabled;
  saveSyncState();
}
export function trackPriority(id: string) {
  const key = syncState.copies[id]?.id;
  return Object.hasOwn(syncState.tags, id)
    ? syncState.tags[id]
    : key
      ? valueOf(syncState.library.tracks[key]?.priority)
      : undefined;
}
export function setTrackPriority(id: string, priority: Priority | null) {
  syncState.tags[id] = priority;
  const key = syncState.copies[id]?.id;
  if (key && syncState.library.tracks[key]) {
    const track = syncState.library.tracks[key]!;
    track.priority = revise(track.priority, priority, syncState.device);
  }
  saveSyncState();
}
export function favouriteArtist(name: string) {
  return !!valueOf(syncState.library.artists[artistKey(name)]);
}
export function toggleArtist(name: string) {
  const key = artistKey(name);
  if (!key || ["__proto__", "constructor", "prototype"].includes(key)) return;
  syncState.library.artists[key] = revise(
    syncState.library.artists[key],
    !favouriteArtist(name),
    syncState.device,
  );
  saveSyncState();
}
export function markRemoval(id: string, action: Removal) {
  const key = syncState.copies[id]?.id ?? id;
  const track = syncState.library.tracks[key];
  if (track && removalOf(track) === "delete") return;
  if (action === "delete") {
    if (!track || removalOf(track) !== "trash" || !hasOneAudioVersion(track)) {
      throw new Error(
        "Sync this track first or resolve the audio version before deleting it.",
      );
    }
    track.purge = revise(
      track.purge,
      track.audio[0]!.value.hash,
      syncState.device,
    );
  }
  if (track) track.removal = revise(track.removal, action, syncState.device);
  const localIds = Object.keys(syncState.copies).filter(
    (id) => syncState.copies[id]!.id === key,
  );
  if (!localIds.length) localIds.push(id);
  for (const localId of localIds) {
    if (action === "active") delete syncState.trash[localId];
    else syncState.trash[localId] = true;
    if (action !== "delete") maskLocalTrack(localId, action === "trash");
  }
  saveSyncState();
}
export function notePlayed(id: string | undefined) {
  if (!id) return;
  const index = recent.indexOf(id);
  if (index >= 0) recent.splice(index, 1);
  recent.unshift(id);
  if (recent.length > 8) recent.pop();
}

export function priorities(ids: string[]): Map<string, number> {
  const rows = new Map<string, number>();
  // A single query per chunk keeps large libraries below SQLite's bind limit.
  for (let start = 0; start < ids.length; start += 700) {
    const part = ids.slice(start, start + 700);
    const params = part.map(() => "?").join(",");
    const result = sqlite.getAllSync<{
      id: string;
      artist: string | null;
      favourite: number;
    }>(
      `
      SELECT t.id, a.artist_name AS artist,
        EXISTS(SELECT 1 FROM tracks_to_playlists p WHERE p.track_id=t.id AND p.playlist_name='favorites') AS favourite
      FROM tracks t LEFT JOIN tracks_to_artists a ON a.track_id=t.id
      WHERE t.id IN (${params})`,
      part,
    );
    for (const row of result) {
      const favorite =
        !!row.favourite || (!!row.artist && favouriteArtist(row.artist));
      const weight = priorityWeight(trackPriority(row.id), favorite);
      rows.set(row.id, Math.max(rows.get(row.id) ?? 0, weight));
    }
  }
  for (const id of recent) if (rows.has(id)) rows.set(id, rows.get(id)! * 0.45);
  return rows;
}
