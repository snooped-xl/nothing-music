// SPDX-License-Identifier: AGPL-3.0-only

export const syncService = "nothing-music-sync";
export const syncVersion = 1;
export const discoveryPort = 53327;
export const api = "/api/nothing-music/v1";
export const favouritesId = "favourites";

export type Priority = "low" | "medium" | "high";
export type Audio = {
  hash: string;
  size: number;
  filename: string;
  title: string;
  artist: string;
  album: string;
};
type Clock = Record<string, number>;
export type Revision<T> = { value: T; clock: Clock };
export type Register<T> = Revision<T>[];
export type Removal = "active" | "trash" | "delete";
export type Track = {
  audio: Register<Audio>;
  favourite?: Register<boolean>;
  priority?: Register<Priority | null>;
  removal?: Register<Removal>;
  purge?: Register<string>;
};
export type Playlist = {
  name: Register<string>;
  tracks: Record<string, Register<boolean>>;
  order?: Register<string[]>;
  removed?: Register<boolean>;
};
export type Library = {
  tracks: Record<string, Track>;
  playlists: Record<string, Playlist>;
  artists: Record<string, Register<boolean>>;
};
export type Peer = { address: string; fingerprint: string; token: string };

export function emptyLibrary(): Library {
  return { tracks: {}, playlists: {}, artists: {} };
}

function covers(a: Clock, b: Clock) {
  return Object.entries(b).every(
    ([device, number]) => (a[device] ?? 0) >= number,
  );
}

export function mergeRegister<T>(
  a: Register<T> = [],
  b: Register<T> = [],
): Register<T> {
  const revisions = [...a, ...b];
  return revisions.filter(
    (revision, index) =>
      !revisions.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          covers(other.clock, revision.clock) &&
          (!covers(revision.clock, other.clock) || otherIndex < index),
      ),
  );
}

export function revise<T>(
  register: Register<T> | undefined,
  value: T,
  device: string,
): Register<T> {
  const clock: Clock = Object.create(null);
  for (const revision of register ?? []) {
    for (const [key, counter] of Object.entries(revision.clock)) {
      clock[key] = Math.max(clock[key] ?? 0, counter);
    }
  }
  clock[device] = (clock[device] ?? 0) + 1;
  return [{ value, clock }];
}

export function valueOf<T>(register: Register<T> | undefined): T | undefined {
  // Concurrent values remain in the register until explicitly resolved.
  return register?.slice().sort((a, b) => {
    const key = (revision: Revision<T>) =>
      JSON.stringify(
        Object.entries(revision.clock).sort(([left], [right]) =>
          left < right ? -1 : 1,
        ),
      );
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  })[0]?.value;
}

export function hasOneAudioVersion(track: Track) {
  return new Set(track.audio.map(({ value }) => value.hash)).size === 1;
}

export function removalOf(track: Track): Removal {
  const states = track.removal?.map(({ value }) => value) ?? [];
  if (states.includes("active")) return "active";
  if (
    states.length &&
    states.every((state) => state === "delete") &&
    hasOneAudioVersion(track) &&
    track.purge?.length === 1 &&
    valueOf(track.purge) === valueOf(track.audio)?.hash
  )
    return "delete";
  return states.length ? "trash" : "active";
}

export function playlistOrder(playlist: Playlist): string[] {
  const members = new Set(
    Object.keys(playlist.tracks).filter((id) => valueOf(playlist.tracks[id])),
  );
  const order = (valueOf(playlist.order) ?? []).filter((id) =>
    members.delete(id),
  );
  return [...order, ...Array.from(members).sort()];
}

function mergeMap<T>(
  a: Record<string, T>,
  b: Record<string, T>,
  merge: (left: T, right: T) => T,
): Record<string, T> {
  return Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [
      key,
      Object.hasOwn(a, key) && Object.hasOwn(b, key)
        ? merge(a[key]!, b[key]!)
        : Object.hasOwn(a, key)
          ? a[key]!
          : b[key]!,
    ]),
  );
}

export function mergeLibrary(a: Library, b: Library): Library {
  return {
    tracks: mergeMap(a.tracks, b.tracks, (l, r) => ({
      audio: mergeRegister(l.audio, r.audio),
      favourite: mergeRegister(l.favourite, r.favourite),
      priority: mergeRegister(l.priority, r.priority),
      removal: mergeRegister(l.removal, r.removal),
      purge: mergeRegister(l.purge, r.purge),
    })),
    playlists: mergeMap(a.playlists, b.playlists, (l, r) => ({
      name: mergeRegister(l.name, r.name),
      tracks: mergeMap(l.tracks, r.tracks, mergeRegister),
      order: mergeRegister(l.order, r.order),
      removed: mergeRegister(l.removed, r.removed),
    })),
    artists: mergeMap(a.artists, b.artists, mergeRegister),
  };
}

export function shuffleWeighted<T>(
  rows: T[],
  weight: (row: T) => number,
  random = Math.random,
): T[] {
  return rows
    .map((row, index) => ({
      row,
      index,
      rank: -Math.log(Math.max(Number.MIN_VALUE, 1 - random())) / weight(row),
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ row }) => row);
}

export function priorityWeight(
  priority: Priority | null | undefined,
  favourite: boolean,
): number {
  return priority === "high"
    ? 4
    : priority === "medium" || (!priority && favourite)
      ? 2
      : 1;
}

export function artistKey(name: string) {
  return name.trim().normalize("NFC").toLowerCase();
}

export function isHash(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function safeFilename(name: string) {
  return (
    name
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .replace(/^[. ]+|[. ]+$/g, "")
      .slice(-160) || "Audio"
  );
}

export function audioExtension(filename: string) {
  return /\.(mp3|flac|m4a|aac|wav|ogg|opus|oga|webm|mp4|aiff|aif|m4b|wma|alac|amr|3gp|mka|ac3|au|ape|dsf|dff|m4p|m4r|mid|midi)$/i
    .exec(filename)?.[1]
    ?.toLowerCase();
}

export function parsePairingCode(code: string): Peer {
  const match =
    /^https:\/\/([a-zA-Z0-9.-]+:[0-9]{1,5})#([a-f0-9]{64})\.([a-f0-9]{48})$/.exec(
      code.trim(),
    );
  if (!match || Number(match[1]!.split(":")[1]) > 65535)
    throw new Error("Invalid Music pairing code.");
  return {
    address: `https://${match[1]}`,
    fingerprint: match[2]!,
    token: match[3]!,
  };
}

const plainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const validKey = (key: string) =>
  key.length > 0 &&
  key.length <= 256 &&
  !["__proto__", "constructor", "prototype"].includes(key);
const validString = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 1024;
const validBool = (value: unknown) => typeof value === "boolean";
const validAudio = (value: unknown) =>
  plainObject(value) &&
  isHash(value.hash) &&
  typeof value.size === "number" &&
  Number.isSafeInteger(value.size) &&
  value.size > 0 &&
  validString(value.filename) &&
  !!audioExtension(value.filename) &&
  validString(value.title) &&
  validString(value.artist) &&
  validString(value.album);

function validMap(value: unknown, valid: (value: unknown) => boolean) {
  return (
    plainObject(value) &&
    Object.entries(value).every(([key, item]) => validKey(key) && valid(item))
  );
}
function validRegister(
  value: unknown,
  valid: (value: unknown) => boolean,
  required = false,
) {
  if (value === undefined) return !required;
  return (
    Array.isArray(value) &&
    (!required || value.length > 0) &&
    value.length <= 32 &&
    value.every(
      (revision) =>
        plainObject(revision) &&
        valid(revision.value) &&
        plainObject(revision.clock) &&
        Object.keys(revision.clock).length > 0 &&
        Object.keys(revision.clock).length <= 32 &&
        validMap(
          revision.clock,
          (n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0,
        ),
    )
  );
}
export function parseLibrary(value: unknown): Library {
  if (
    !plainObject(value) ||
    !validMap(
      value.tracks,
      (item) =>
        plainObject(item) &&
        validRegister(item.audio, validAudio, true) &&
        validRegister(item.favourite, validBool) &&
        validRegister(
          item.priority,
          (v) => v === null || v === "low" || v === "medium" || v === "high",
        ) &&
        validRegister(item.purge, isHash) &&
        validRegister(
          item.removal,
          (v) => v === "active" || v === "trash" || v === "delete",
        ),
    ) ||
    !validMap(
      value.playlists,
      (item) =>
        plainObject(item) &&
        validRegister(item.name, validString, true) &&
        validRegister(item.removed, validBool) &&
        validMap(item.tracks, (v) => validRegister(v, validBool, true)) &&
        validRegister(
          item.order,
          (v) =>
            Array.isArray(v) &&
            v.every((id) => typeof id === "string" && validKey(id)),
        ),
    ) ||
    !validMap(value.artists, (item) => validRegister(item, validBool, true))
  ) {
    throw new Error("Invalid Music library manifest.");
  }
  return value as Library;
}
