// SPDX-License-Identifier: AGPL-3.0-only
import type {
  SpotifyAlbum,
  SpotifyArtist,
  SpotifyCall,
  SpotifyPage,
  SpotifyPlaylist,
  SpotifyTrack,
} from "./api";

export type Section =
  | { kind: "home" | "liked" | "playlists" | "top" | "recent" }
  | { kind: "playlist"; item: SpotifyPlaylist }
  | { kind: "album"; item: SpotifyAlbum }
  | { kind: "artist"; item: SpotifyArtist }
  | {
      kind: "search";
      query: string;
      filter: "tracks" | "playlists" | "albums" | "artists";
    };
type Row =
  | { kind: "track"; item: SpotifyTrack }
  | { kind: "playlist"; item: SpotifyPlaylist }
  | { kind: "album"; item: SpotifyAlbum }
  | { kind: "artist"; item: SpotifyArtist }
  | { kind: "heading"; title: string };
export type LibraryRow = Row;
const tracks = (items: SpotifyTrack[]): Row[] =>
  items.map((item) => ({ kind: "track", item }));
const playlists = (items: SpotifyPlaylist[]): Row[] =>
  items.map((item) => ({ kind: "playlist", item }));
const albums = (items: SpotifyAlbum[]): Row[] =>
  items.map((item) => ({ kind: "album", item }));
const artists = (items: SpotifyArtist[]): Row[] =>
  items.map((item) => ({ kind: "artist", item }));
export function sectionTitle(section: Section) {
  if ("item" in section) return section.item.title;
  if (section.kind === "search") return "Search results";
  return {
    home: "For you",
    liked: "Liked songs",
    playlists: "Your playlists",
    recent: "Recently played",
    top: "Your top tracks",
  }[section.kind];
}

export async function loadSpotifyPage(
  api: SpotifyCall,
  section: Section,
  offset: number,
): Promise<SpotifyPage<Row> & { partial?: boolean }> {
  switch (section.kind) {
    case "home": {
      const groups = await Promise.allSettled([
        api("recent", undefined).then((r) => ({
          title: "Recently played",
          rows: tracks(r.slice(0, 5)),
        })),
        api("playlists", {}).then((r) => ({
          title: "Your playlists",
          rows: playlists(r.items.slice(0, 5)),
        })),
        api("top", {}).then((r) => ({
          title: "Your top tracks",
          rows: tracks(r.items.slice(0, 5)),
        })),
        api("liked", {}).then((r) => ({
          title: "Liked songs",
          rows: tracks(r.items.slice(0, 5)),
        })),
      ]);
      const items: Row[] = [];
      let misses = 0;
      for (const group of groups) {
        if (group.status === "rejected") {
          misses++;
          continue;
        }
        if (group.value.rows.length)
          items.push(
            { kind: "heading", title: group.value.title },
            ...group.value.rows,
          );
      }
      if (misses === groups.length && groups[0]?.status === "rejected")
        throw groups[0].reason;
      return { items, nextOffset: null, partial: misses > 0 };
    }
    case "recent":
      return {
        items: tracks(await api("recent", undefined)),
        nextOffset: null,
      };
    case "playlists": {
      const p = await api("playlists", { offset });
      return { ...p, items: playlists(p.items) };
    }
    case "liked":
    case "top": {
      const p = await api(section.kind, { offset });
      return { ...p, items: tracks(p.items) };
    }
    case "playlist": {
      const p = await api("playlist", { offset, id: section.item.id });
      return { ...p, items: tracks(p.items) };
    }
    case "artist": {
      const p = await api("artist", { offset, id: section.item.id });
      return { ...p, items: albums(p.items) };
    }
    case "album": {
      const a = section.item,
        p = await api("album", { offset, id: a.id });
      return {
        ...p,
        items: tracks(
          p.items.map((t) => ({
            ...t,
            album: t.album || a.title,
            cover: t.cover ?? a.cover,
          })),
        ),
      };
    }
    case "search": {
      const result = await api("search", { query: section.query, offset });
      switch (section.filter) {
        case "tracks":
          return { ...result.tracks, items: tracks(result.tracks.items) };
        case "artists":
          return { ...result.artists, items: artists(result.artists.items) };
        case "albums":
          return { ...result.albums, items: albums(result.albums.items) };
        case "playlists":
          return {
            ...result.playlists,
            items: playlists(result.playlists.items),
          };
      }
    }
  }
}
