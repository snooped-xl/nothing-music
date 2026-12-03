// SPDX-License-Identifier: AGPL-3.0-only

import { nativeMusicSync as native } from "@missingcore/native-utils";
import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { db } from "~/db";
import {
  playlists,
  tracks,
  tracksPlayEvents,
  tracksToPlaylists,
} from "~/db/schema";
import { getImageUri } from "~/lib/file-system";
import { clearAllQueries } from "~/lib/react-query";
import { deleteManagedCopy } from "~/modules/library-sync/legacy-downloads";
import { FavoritesPlaylistKey } from "~/modules/media/constants";
import { findAndSaveAudio } from "~/modules/startup/scanning/core/audio";
import { findAndSaveArtwork } from "~/modules/startup/scanning/core/artwork";
import { Queue } from "~/stores/Playback/actions";
import {
  audioExtension,
  mergeLibrary,
  parseLibrary,
  parsePairingCode,
  playlistOrder,
  removalOf,
  revise,
  safeFilename,
  syncService,
  syncVersion,
  valueOf,
} from "./model";
import type { Audio, Library, Peer } from "./model";
import { maskLocalTrack, saveSyncState, syncState } from "./state";

const state = syncState;
let active: Promise<string> | undefined;

const linkFailure =
  /timed? out|failed to connect|connection refused|unreachable|connection reset|broken pipe|connection abort|unexpected end of stream/i;

export function syncErrorMessage(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  const reasons = detail.split(/\r?\n\s*→ Caused by:\s*/);
  const firstLine = reasons.at(-1)?.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (/certificate changed|Pair this device first/i.test(detail))
    return "Pair the desktop again using a fresh code.";
  if (linkFailure.test(firstLine))
    return "Lost the desktop connection. Keep both apps open on the same network and retry.";
  if (
    !firstLine ||
    /HostFunction|(?:java|kotlin)\.|(?:file|content):\/\//i.test(firstLine)
  )
    return "Sync couldn’t finish. Check the music files and retry.";
  return firstLine.slice(0, 240);
}

async function request<T>(
  peer: Peer,
  method: string,
  route: string,
  body?: unknown,
): Promise<T> {
  return JSON.parse(
    await native.request(
      peer.address,
      peer.fingerprint,
      peer.token,
      method,
      route,
      body === undefined ? "" : JSON.stringify(body),
    ),
  );
}
export async function loadPeer() {
  const value = await native.loadPeer();
  return value ? (JSON.parse(value) as Peer) : undefined;
}
export async function forgetPeer() {
  await native.savePeer("");
}
export async function pairWithDesktop(code: string): Promise<Peer> {
  const pairing = parsePairingCode(code);
  const result = await request<{
    token: string;
    service: string;
    version: number;
  }>({ ...pairing, token: "" }, "POST", "/pair", { code: pairing.token });
  if (
    result.service !== syncService ||
    result.version !== syncVersion ||
    !/^[a-f0-9]{48}$/.test(result.token)
  ) {
    throw new Error("The desktop uses a different sync protocol.");
  }
  const peer = { ...pairing, token: result.token };
  await native.savePeer(JSON.stringify(peer));
  return peer;
}
async function reconnect(peer: Peer) {
  const discovered = JSON.parse(await native.discover()) as {
    address: string;
    fingerprint: string;
  }[];
  const match = discovered.find(
    ({ fingerprint }) => fingerprint === peer.fingerprint,
  );
  if (!match || match.address === peer.address) return peer;
  const newPeer = { ...peer, address: match.address };
  await request(newPeer, "GET", "/status");
  await native.savePeer(JSON.stringify(newPeer));
  return newPeer;
}
export async function desktopRequested(peer: Peer) {
  const status = await request<{ requested: boolean }>(peer, "GET", "/status");
  return status.requested === true;
}

type LocalCopy = {
  id: string;
  hash: string;
  uri: string;
  albumId: string | null;
  custom: string | null;
  embedded: string | null;
  album: string | null;
};

async function snapshot(progress: (text: string) => void, captureEdits = true) {
  const rows = await db.query.tracks.findMany({
    with: {
      album: {
        columns: { name: true, altArtwork: true, embeddedArtwork: true },
      },
      tracksToArtists: { columns: { artistName: true } },
      tracksToPlaylists: { columns: { playlistName: true, position: true } },
    },
  });
  const byHash = new Map(
    Object.entries(state.library.tracks).flatMap(([id, track]) =>
      track.audio.map(({ value }) => [value.hash, id] as const),
    ),
  );
  const available = new Map<string, LocalCopy>();
  const unreadable: string[] = [];
  const members: Record<string, { id: string; position: number }[]> =
    Object.create(null);
  for (const [index, row] of rows.entries()) {
    if (index % 25 === 0)
      progress(`Checking tracks ${index + 1} / ${rows.length}`);
    if (!audioExtension(row.uri)) continue;
    const previousCopy = state.copies[row.id];
    const last = previousCopy?.uri === row.uri ? previousCopy : undefined;
    try {
      const file = await native.inspect(
        row.uri,
        last?.size ?? 0,
        last?.mtime ?? 0,
        last?.hash ?? "",
      );
      if (!file) {
        unreadable.push(row.name);
        continue;
      }
      const { filename, hash, mtime, size } = file;
      const id = byHash.get(hash) ?? last?.id ?? hash;
      const audio: Audio = {
        hash,
        size,
        filename: filename.slice(-512),
        title: row.name.slice(0, 1024),
        album: row.album?.name.slice(0, 1024) ?? "",
        artist: row.tracksToArtists
          .map(({ artistName }) => artistName)
          .join(", ")
          .slice(0, 1024),
      };
      const previous = state.library.tracks[id];
      if (!previous)
        state.library.tracks[id] = {
          audio: revise(undefined, audio, state.device),
        };
      else if (!byHash.has(hash))
        previous.audio = revise(previous.audio, audio, state.device);
      const track = state.library.tracks[id]!;
      byHash.set(hash, id);
      state.copies[row.id] = { id, hash, uri: row.uri, size, mtime };
      available.set(row.id, {
        id,
        hash,
        uri: row.uri,
        albumId: row.albumId,
        custom: getImageUri(
          row.altArtwork ??
            (row.embeddedArtwork ? null : row.album?.altArtwork),
        ),
        embedded: getImageUri(row.embeddedArtwork),
        album: getImageUri(row.album?.embeddedArtwork),
      });
      if (!captureEdits) continue;
      if (state.trash[row.id] && !valueOf(track.removal))
        track.removal = revise(track.removal, "trash", state.device);
      if (removalOf(track) === "delete") continue;
      for (const { playlistName, position } of row.tracksToPlaylists) {
        (members[playlistName] ??= []).push({ id, position });
      }
      if (
        Object.hasOwn(state.tags, row.id) &&
        state.tags[row.id] !== valueOf(track.priority)
      ) {
        track.priority = revise(
          track.priority,
          state.tags[row.id] ?? null,
          state.device,
        );
      }
    } catch {
      unreadable.push(row.name);
    }
  }
  if (!captureEdits) {
    saveSyncState();
    return { available, unreadable };
  }
  const availableIds = new Set([...available.values()].map(({ id }) => id));
  const favouriteIds = new Set(
    members[FavoritesPlaylistKey]?.map(({ id }) => id),
  );
  for (const id of availableIds) {
    const track = state.library.tracks[id]!;
    if (removalOf(track) === "delete") continue;
    const isFavourite = favouriteIds.has(id);
    if (isFavourite !== !!valueOf(track.favourite)) {
      track.favourite = revise(track.favourite, isFavourite, state.device);
    }
  }
  const lists = await db.query.playlists.findMany({ columns: { name: true } });
  const currentNames = new Set(lists.map(({ name }) => name));
  for (const [id, name] of Object.entries(state.playlistNames)) {
    const entry = state.library.playlists[id];
    if (entry && !currentNames.has(name) && !valueOf(entry.removed)) {
      entry.removed = revise(entry.removed, true, state.device);
    }
  }
  for (const { name } of lists) {
    if (name === FavoritesPlaylistKey) continue;
    const key =
      Object.keys(state.playlistNames).find(
        (id) => state.playlistNames[id] === name,
      ) ?? createId();
    state.playlistNames[key] = name;
    const list = (state.library.playlists[key] ??= {
      name: revise(undefined, name, state.device),
      tracks: {},
    });
    const localOrder = [
      ...new Set(
        (members[name] ?? [])
          .sort((a, b) => a.position - b.position)
          .map(({ id }) => id),
      ),
    ];
    const previousProjection = state.projectedPlaylists[key] ?? [];
    for (const id of localOrder)
      if (!valueOf(list.tracks[id]))
        list.tracks[id] = revise(list.tracks[id], true, state.device);
    for (const id of previousProjection) {
      if (!localOrder.includes(id) && availableIds.has(id)) {
        list.tracks[id] = revise(list.tracks[id], false, state.device);
      }
    }
    if (JSON.stringify(previousProjection) !== JSON.stringify(localOrder)) {
      const mergedOrder = [
        ...localOrder,
        ...playlistOrder(list).filter((id) => !localOrder.includes(id)),
      ];
      list.order = revise(list.order, mergedOrder, state.device);
    }
    state.projectedPlaylists[key] = localOrder;
  }
  saveSyncState();
  return { available, unreadable };
}

function byMembership(name: string, trackId: string) {
  return and(
    eq(tracksToPlaylists.playlistName, name),
    eq(tracksToPlaylists.trackId, trackId),
  );
}

async function projectLibrary(
  available: Awaited<ReturnType<typeof snapshot>>["available"],
) {
  const localById = new Map<string, string>();
  const unavailable: string[] = [];
  for (const [local, { id, hash }] of available) {
    const track = state.library.tracks[id];
    if (!track) continue;
    const removal = removalOf(track);
    if (removal === "active") delete state.trash[local];
    const eligible =
      removal !== "delete" &&
      !state.trash[local] &&
      valueOf(track.audio)?.hash === hash;
    const existing = localById.get(id);
    maskLocalTrack(local, !eligible || !!existing);
    if (!eligible || existing) unavailable.push(local);
    else localById.set(id, local);
    if (eligible && Object.hasOwn(state.tags, local)) delete state.tags[local];
  }
  // If a rescan changed the device MediaStore ID, reattach local play events.
  await db.transaction(async (tx) => {
    for (const [oldId, copy] of Object.entries(state.copies)) {
      const current = localById.get(copy.id);
      if (current && oldId !== current) {
        await tx
          .update(tracksPlayEvents)
          .set({ trackId: current })
          .where(eq(tracksPlayEvents.trackId, oldId));
      }
    }
    await tx
      .insert(playlists)
      .values({ name: FavoritesPlaylistKey })
      .onConflictDoNothing();
    const fav = await tx.query.tracksToPlaylists.findMany({
      where: (t, { eq }) => eq(t.playlistName, FavoritesPlaylistKey),
    });
    const favouriteIds = new Set(fav.map(({ trackId }) => trackId));
    let position = fav.reduce((max, item) => Math.max(max, item.position), -1);
    for (const [id, local] of localById) {
      const present = favouriteIds.has(local);
      const favourite = !!valueOf(state.library.tracks[id]?.favourite);
      if (!present && favourite) {
        await tx
          .insert(tracksToPlaylists)
          .values({
            trackId: local,
            playlistName: FavoritesPlaylistKey,
            position: ++position,
          })
          .onConflictDoNothing();
      } else if (present && !favourite) {
        await tx
          .delete(tracksToPlaylists)
          .where(byMembership(FavoritesPlaylistKey, local));
      }
    }
    // Drop stale memberships from duplicate copies so they cannot re-favourite a track.
    for (const { trackId } of fav) {
      const copy = available.get(trackId);
      if (copy && localById.has(copy.id) && localById.get(copy.id) !== trackId)
        await tx
          .delete(tracksToPlaylists)
          .where(byMembership(FavoritesPlaylistKey, trackId));
    }
    const rows = await tx.query.playlists.findMany({ columns: { name: true } });
    const names = new Set(rows.map(({ name }) => name));
    for (const [id, list] of Object.entries(state.library.playlists)) {
      const oldName = state.playlistNames[id];
      if (valueOf(list.removed)) {
        if (oldName)
          await tx.delete(playlists).where(eq(playlists.name, oldName));
        delete state.playlistNames[id];
        delete state.projectedPlaylists[id];
        continue;
      }
      const want =
        (valueOf(list.name) ?? "Playlist").trim().slice(0, 120) || "Playlist";
      let name = want;
      for (let suffix = 2; names.has(name) && name !== oldName; suffix += 1)
        name = `${want} (${suffix})`;
      names.add(name);
      if (oldName && oldName !== name) {
        await tx
          .update(playlists)
          .set({ name })
          .where(eq(playlists.name, oldName));
        names.delete(oldName);
      }
      await tx.insert(playlists).values({ name }).onConflictDoNothing();
      state.playlistNames[id] = name;
      const existing = await tx.query.tracksToPlaylists.findMany({
        where: (t, { eq }) => eq(t.playlistName, name),
      });
      const order = playlistOrder(list);
      const next = order.flatMap((key, index) => {
        const local = localById.get(key);
        return local ? [{ local, key, index }] : [];
      });
      // Keep unmatched local entries, such as filtered audio that has yet to be indexed.
      for (const row of existing) {
        if (
          available.has(row.trackId) &&
          !next.some(({ local }) => local === row.trackId) &&
          removalOf(state.library.tracks[state.copies[row.trackId]!.id]!) !==
            "trash"
        ) {
          await tx
            .delete(tracksToPlaylists)
            .where(byMembership(name, row.trackId));
        }
      }
      for (const { local, index } of next) {
        await tx
          .insert(tracksToPlaylists)
          .values({ trackId: local, playlistName: name, position: index })
          .onConflictDoUpdate({
            target: [tracksToPlaylists.trackId, tracksToPlaylists.playlistName],
            set: { position: index },
          });
      }
      state.projectedPlaylists[id] = next.map(({ key }) => key);
    }
  });
  saveSyncState();
  if (unavailable.length) await Queue.removeIds(unavailable);
  clearAllQueries();
}

type PreparedCover = {
  track: string;
  image: string;
  kind: "custom" | "sidecar" | "album";
  uri: string;
  size: number;
};

async function syncCovers(
  peer: Peer,
  available: Map<string, LocalCopy>,
  present: Set<string>,
  progress: (text: string) => void,
  failures: string[],
) {
  const folderOf = (uri: string) => uri.slice(0, uri.lastIndexOf("/"));
  const albumsByFolder = new Map<string, Set<string | null>>();
  for (const copy of available.values()) {
    const folder = folderOf(copy.uri);
    const albums = albumsByFolder.get(folder) ?? new Set();
    albums.add(copy.albumId);
    albumsByFolder.set(folder, albums);
  }
  const copies = [...available.values()]
    .filter(
      ({ id, hash }) =>
        present.has(hash) && removalOf(state.library.tracks[id]!) === "active",
    )
    .sort((a, b) => a.uri.localeCompare(b.uri));
  let sent = 0;
  let failed = 0;
  try {
    for (let i = 0; i < copies.length; i += 128) {
      progress(
        `Checking cover images ${Math.min(i + 128, copies.length)} / ${copies.length}`,
      );
      const batch = copies
        .slice(i, i + 128)
        .map(({ hash: track, uri, custom, embedded, album }) => ({
          track,
          uri,
          custom,
          embedded,
          album,
          folder: albumsByFolder.get(folderOf(uri))?.size === 1,
        }));
      const prepared = JSON.parse(
        await native.prepareArtwork(JSON.stringify(batch)),
      ) as {
        items: PreparedCover[];
        failed: number;
      };
      failed += prepared.failed;
      if (!prepared.items.length) continue;
      // A library can contain duplicate audio in different directories. Give an explicit
      // user choice preference within the batch and send only one binding per audio hash.
      const byTrack = new Map<string, PreparedCover>();
      for (const item of prepared.items)
        if (!byTrack.has(item.track) || item.kind === "custom")
          byTrack.set(item.track, item);
      const items = [...byTrack.values()].map(({ track, image, kind }) => ({
        track,
        image,
        kind,
      }));
      const plan = await request<{ missing: string[] }>(
        peer,
        "POST",
        "/artwork/plan",
        { items },
      );
      const images = new Map(prepared.items.map((item) => [item.image, item]));
      const skipped = new Set<string>();
      for (const hash of new Set(plan.missing)) {
        const image = images.get(hash);
        if (!image)
          throw new Error("Desktop requested an unknown cover image.");
        try {
          await native.uploadArtwork(
            peer.address,
            peer.fingerprint,
            peer.token,
            hash,
            image.uri,
            image.size,
          );
          sent++;
        } catch (error) {
          if (error instanceof Error && linkFailure.test(error.message))
            throw error;
          skipped.add(hash);
          failed++;
        }
      }
      const ready = items.filter((item) => !skipped.has(item.image));
      if (ready.length)
        await request(peer, "POST", "/artwork/commit", { items: ready });
    }
  } finally {
    await native.finishArtwork();
  }
  if (failed)
    failures.push(
      `${failed} cover image(s) couldn’t be read or transferred. Check folder access and retry.`,
    );
  return sent;
}

export function synchronize(peer: Peer, progress: (text: string) => void) {
  if (active) return active;
  active = syncOnce(peer, progress).finally(() => {
    active = undefined;
  });
  return active;
}

async function syncOnce(original: Peer, progress: (text: string) => void) {
  let peer = original;
  type Status = { capabilities?: string[] };
  let status: Status;
  try {
    status = await request<Status>(peer, "GET", "/status");
  } catch (error) {
    peer = await reconnect(peer).catch(() => original);
    if (peer === original) throw error;
    status = await request<Status>(peer, "GET", "/status");
  }
  progress("Scanning Android music…");
  await findAndSaveAudio();
  let { available, unreadable } = await snapshot(progress);
  const exchange = await request<{ library: Library; present: string[] }>(
    peer,
    "POST",
    "/library",
    state.library,
  );
  state.library = mergeLibrary(state.library, parseLibrary(exchange.library));
  saveSyncState();
  const present = new Set(exchange.present);
  const downloaded = new Map<string, string>();
  let sent = 0;
  const failures: string[] = [];
  const entries = Object.entries(state.library.tracks);
  const proposed = entries.flatMap(([id, track]) =>
    removalOf(track) === "delete"
      ? [{ id, hash: valueOf(track.audio)!.hash }]
      : [],
  );
  const deletion = proposed.length
    ? await request<{ accepted: string[]; pending: string[] }>(
        peer,
        "POST",
        "/commit-deletions",
        { items: proposed },
      )
    : { accepted: [], pending: [] };
  if (deletion.pending.length)
    failures.push(
      `The desktop has ${deletion.pending.length} pending deletion(s).`,
    );
  const approved = new Set(deletion.accepted);
  const originalsByHash = new Map(
    [...available.values()].map((copy) => [copy.hash, copy]),
  );
  for (const [index, [id, entry]] of entries.entries()) {
    const removal = removalOf(entry);
    if (removal === "trash") continue;
    const versions = new Map(
      entry.audio.map(({ value }) => [value.hash, value]),
    );
    for (const audio of versions.values()) {
      const direct = originalsByHash.get(audio.hash);
      try {
        if (removal === "delete") {
          if (!approved.has(id))
            throw new Error("Desktop deletion approval needs a fresh sync.");
          const copies = Object.entries(state.copies).filter(
            ([, copy]) => copy.id === id && copy.hash === audio.hash,
          );
          for (const [localId, copy] of copies) {
            maskLocalTrack(localId, true);
            if (!(await deleteManagedCopy(localId, copy.uri, copy.hash)))
              throw new Error("Waiting for Android approval.");
            available.delete(localId);
            delete state.copies[localId];
            delete state.trash[localId];
            await db
              .delete(tracks)
              .where(and(eq(tracks.id, localId), eq(tracks.uri, copy.uri)));
            saveSyncState();
          }
          delete state.deletionErrors[id];
          if (copies.length) await Queue.removeIds(copies.map(([id]) => id));
          saveSyncState();
        } else if (
          !direct &&
          !downloaded.has(audio.hash) &&
          present.has(audio.hash)
        ) {
          progress(
            `Downloading ${index + 1} / ${entries.length} — ${audio.title}`,
          );
          await native.download(
            peer.address,
            peer.fingerprint,
            peer.token,
            audio.hash,
            safeFilename(audio.filename),
            audio.size,
          );
          downloaded.set(audio.hash, audio.title);
        } else if (direct && !present.has(audio.hash)) {
          progress(
            `Uploading ${index + 1} / ${entries.length} — ${audio.title}`,
          );
          await native.upload(
            peer.address,
            peer.fingerprint,
            peer.token,
            audio.hash,
            audio.size,
            direct.uri,
          );
          sent++;
          present.add(audio.hash);
        } else if (!direct && !present.has(audio.hash)) {
          failures.push(`${audio.title} is unavailable on both devices.`);
        }
      } catch (error) {
        if (error instanceof Error && linkFailure.test(error.message))
          throw error;
        if (removal === "delete") {
          state.deletionErrors[id] = syncErrorMessage(error);
          saveSyncState();
        }
        failures.push(
          `${audio.title.slice(0, 120)} — ${syncErrorMessage(error)}`,
        );
      }
    }
  }
  if (downloaded.size) {
    progress("Indexing downloaded music…");
    await findAndSaveAudio();
    ({ available, unreadable } = await snapshot(progress, false));
  }
  let coversSent = 0;
  if (status.capabilities?.includes("artwork-v1")) {
    try {
      coversSent = await syncCovers(
        peer,
        available,
        present,
        progress,
        failures,
      );
    } catch (error) {
      failures.push(`Cover images are pending. ${syncErrorMessage(error)}`);
    }
  }
  await projectLibrary(available);
  const indexed = new Set([...available.values()].map(({ hash }) => hash));
  for (const [hash, title] of downloaded)
    if (!indexed.has(hash))
      failures.push(`${title} is downloaded and awaiting Android indexing.`);
  if (unreadable.length)
    failures.unshift(
      `${unreadable.length} audio file(s) couldn’t be read on Android. ${unreadable.slice(0, 2).join(", ")}.`,
    );
  const received = [...downloaded.keys()].filter((hash) =>
    indexed.has(hash),
  ).length;
  const summary =
    `Sent ${sent} · Received ${received}` +
    (coversSent ? ` · Sent ${coversSent} cover(s)` : "");
  const pending = failures.length
    ? `${failures.length} pending. ${failures.slice(0, 3).join(" ")}`
    : "";
  await request(peer, "POST", "/complete", { pending });
  if (received)
    void findAndSaveArtwork()
      .then(() => clearAllQueries())
      .catch(console.warn);
  return pending ? `${summary}\n${pending}` : summary;
}
