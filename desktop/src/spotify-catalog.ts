// SPDX-License-Identifier: AGPL-3.0-only
import type {
  SpotifyAlbum,
  SpotifyArtist,
  SpotifyPlaylist,
  SpotifyTrack,
} from "../../mobile/src/modules/spotify/api";
import { spotifyCall as api, spotifyError } from "./spotify-transport";
export type Screen =
  | { kind: "home" }
  | { kind: "liked" }
  | { kind: "playlists" }
  | { kind: "queue" }
  | { kind: "search"; query: string }
  | { kind: "playlist"; item: SpotifyPlaylist }
  | { kind: "album"; item: SpotifyAlbum }
  | { kind: "artist"; item: SpotifyArtist };
export type Catalogue = {
  tracks: SpotifyTrack[];
  playlists: SpotifyPlaylist[];
  albums: SpotifyAlbum[];
  artists: SpotifyArtist[];
  recent: SpotifyTrack[];
  next: number | null;
  warning: string;
};
export function emptyCatalogue(): Catalogue {
  return {
    tracks: [],
    playlists: [],
    albums: [],
    artists: [],
    recent: [],
    next: null,
    warning: "",
  };
}
function unique<T extends { id: string }>(items: T[]) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}
export async function loadCatalogue(
  screen: Screen,
  offset = 0,
): Promise<Catalogue> {
  const catalog = emptyCatalogue();
  switch (screen.kind) {
    case "home": {
      const result = await Promise.allSettled([
        api("top", {}).then((page) => {
          catalog.tracks = page.items.slice(0, 6);
        }),
        api("recent", undefined).then((tracks) => {
          catalog.recent = unique(tracks).slice(0, 6);
        }),
        api("playlists", {}).then((page) => {
          catalog.playlists = page.items.slice(0, 6);
        }),
      ]);
      const failed = result.filter((row) => row.status === "rejected");
      if (failed.length === result.length) throw failed[0].reason;
      catalog.warning = failed.length ? spotifyError(failed[0].reason) : "";
      break;
    }
    case "queue":
      catalog.tracks = await api("queue", undefined);
      break;
    case "search": {
      const r = await api("search", { query: screen.query, offset });
      catalog.tracks = r.tracks.items;
      catalog.playlists = r.playlists.items;
      catalog.albums = r.albums.items;
      catalog.artists = r.artists.items;
      const offsets = Object.values(r).flatMap((p) =>
        p.nextOffset !== null && p.nextOffset > offset ? [p.nextOffset] : [],
      );
      catalog.next = offsets.length ? Math.min(...offsets) : null;
      break;
    }
    case "playlists": {
      const page = await api("playlists", { offset });
      catalog.playlists = page.items;
      catalog.next = page.nextOffset;
      break;
    }
    case "artist": {
      const page = await api("artist", { id: screen.item.id, offset });
      catalog.albums = page.items;
      catalog.next = page.nextOffset;
      break;
    }
    case "liked":
    case "album":
    case "playlist": {
      if (screen.kind === "playlist" && !screen.item.canBrowse) break;
      const page =
        screen.kind === "liked"
          ? await api("liked", { offset })
          : await api(screen.kind, { id: screen.item.id, offset });
      catalog.tracks = page.items;
      catalog.next = page.nextOffset;
      break;
    }
  }
  return catalog;
}
export function appendCatalogue(
  older: Catalogue,
  next: Catalogue,
  kind: Screen["kind"],
): Catalogue {
  return {
    ...next,
    tracks:
      kind === "playlist"
        ? [...older.tracks, ...next.tracks]
        : unique([...older.tracks, ...next.tracks]),
    albums: unique([...older.albums, ...next.albums]),
    artists: unique([...older.artists, ...next.artists]),
    playlists: unique([...older.playlists, ...next.playlists]),
  };
}
