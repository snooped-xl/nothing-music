// SPDX-License-Identifier: AGPL-3.0-only
export type SpotifyTrack = {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  cover: string | null;
  durationMs: number;
  contextIndex?: number;
  playable: boolean;
};
export type SpotifyPlaylist = {
  id: string;
  uri: string;
  title: string;
  owner: string;
  cover: string | null;
  count: number | null;
  canBrowse: boolean;
  ownerId?: string;
  collaborative?: boolean;
};
export type SpotifyAlbum = {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
  year: string;
};
export type SpotifyArtist = { id: string; title: string; cover: string | null };
export type SpotifyDevice = {
  id: string;
  name: string;
  type: string;
  active: boolean;
  restricted: boolean;
  volume: number | null;
};
export type SpotifyPlayback = {
  track: SpotifyTrack | null;
  playing: boolean;
  positionMs: number;
  device: SpotifyDevice | null;
  shuffle: boolean;
  repeat: "off" | "track" | "context";
  timestamp: number;
};
export type SpotifyPage<T> = { items: T[]; nextOffset: number | null };
export type SpotifyProfile = { id: string; name: string };
export interface SpotifyOperations {
  me: [undefined, SpotifyProfile];
  playlists: [{ offset?: number }, SpotifyPage<SpotifyPlaylist>];
  playlist: [{ id: string; offset?: number }, SpotifyPage<SpotifyTrack>];
  liked: [{ offset?: number }, SpotifyPage<SpotifyTrack>];
  top: [{ offset?: number }, SpotifyPage<SpotifyTrack>];
  recent: [undefined, SpotifyTrack[]];
  search: [
    { query: string; offset?: number },
    {
      tracks: SpotifyPage<SpotifyTrack>;
      playlists: SpotifyPage<SpotifyPlaylist>;
      albums: SpotifyPage<SpotifyAlbum>;
      artists: SpotifyPage<SpotifyArtist>;
    },
  ];
  album: [{ id: string; offset?: number }, SpotifyPage<SpotifyTrack>];
  artist: [{ id: string; offset?: number }, SpotifyPage<SpotifyAlbum>];
  addToPlaylist: [{ playlistId: string; trackId: string }, void];
  createPlaylist: [{ name: string }, SpotifyPlaylist];
  contains: [{ ids: string[] }, boolean[]];
  save: [{ id: string; saved: boolean }, void];
  playback: [undefined, SpotifyPlayback | null];
  devices: [undefined, SpotifyDevice[]];
  queue: [undefined, SpotifyTrack[]];
  play: [
    {
      deviceId?: string;
      trackId?: string;
      playlistId?: string;
      albumId?: string;
      positionMs?: number;
      contextIndex?: number;
    },
    void,
  ];
  pause: [{ deviceId?: string }, void];
  next: [{ deviceId?: string }, void];
  previous: [{ deviceId?: string }, void];
  seek: [{ deviceId?: string; positionMs: number }, void];
  transfer: [{ deviceId: string; play: boolean }, void];
  enqueue: [{ deviceId?: string; id: string }, void];
  shuffle: [{ deviceId?: string; enabled: boolean }, void];
  repeat: [{ deviceId?: string; mode: "off" | "track" | "context" }, void];
  volume: [{ deviceId?: string; percent: number }, void];
}
export type SpotifyMethod = keyof SpotifyOperations;
export type SpotifyCall = <K extends SpotifyMethod>(
  method: K,
  args: SpotifyOperations[K][0],
) => Promise<SpotifyOperations[K][1]>;

type Fields = Record<string, unknown>;
function fields(v: unknown): Fields {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {};
}
function list(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function cover(images: unknown): string | null {
  for (const item of list(images)) {
    const url = str(fields(item).url);
    if (url.startsWith("https://")) return url;
  }
  return null;
}
function track(v: unknown): SpotifyTrack | null {
  const t = fields(v);
  if (!validId(t.id) || (t.type && t.type !== "track") || t.is_local)
    return null;
  const album = fields(t.album);
  return {
    id: t.id,
    uri: "spotify:track:" + t.id,
    title: str(t.name),
    artist: list(t.artists)
      .map((a) => str(fields(a).name))
      .filter(Boolean)
      .join(", "),
    album: str(album.name),
    cover: cover(album.images),
    durationMs: num(t.duration_ms),
    playable: t.is_playable !== false && !fields(t.restrictions).reason,
  };
}
function contextTrack(v: unknown, index: number) {
  const item = track(v);
  return item ? { ...item, contextIndex: index } : null;
}
function playlist(v: unknown): SpotifyPlaylist | null {
  const p = fields(v);
  if (!validId(p.id)) return null;
  const items = p.items ?? p.tracks;
  return {
    id: p.id,
    uri: "spotify:playlist:" + p.id,
    title: str(p.name),
    owner: str(fields(p.owner).display_name),
    cover: cover(p.images),
    count:
      typeof fields(items).total === "number" ? num(fields(items).total) : null,
    ownerId: str(fields(p.owner).id),
    collaborative: p.collaborative === true,
    canBrowse: items != null || p.collaborative === true,
  };
}
function artist(v: unknown): SpotifyArtist | null {
  const a = fields(v);
  return validId(a.id)
    ? { id: a.id, title: str(a.name), cover: cover(a.images) }
    : null;
}
function album(v: unknown): SpotifyAlbum | null {
  const a = fields(v);
  return validId(a.id)
    ? {
        id: a.id,
        title: str(a.name),
        cover: cover(a.images),
        artist: list(a.artists)
          .map((v) => str(fields(v).name))
          .filter(Boolean)
          .join(", "),
        year: str(a.release_date).slice(0, 4),
      }
    : null;
}
function device(v: unknown): SpotifyDevice | null {
  const d = fields(v);
  if (!d.name && !d.id) return null;
  return {
    id: str(d.id),
    name: str(d.name),
    type: str(d.type),
    active: !!d.is_active,
    restricted: !!d.is_restricted || !d.id,
    volume:
      d.supports_volume !== false && typeof d.volume_percent === "number"
        ? d.volume_percent
        : null,
  };
}
function mapPage<T>(
  data: unknown,
  read: (v: unknown, index: number) => T | null,
  requestedOffset: number,
): SpotifyPage<T> {
  const p = fields(data);
  const raw = list(p.items);
  const items = raw
    .map((entry, index) => read(entry, requestedOffset + index))
    .filter((v): v is T => v !== null);
  const advance = num(p.limit) || raw.length;
  return {
    items,
    nextOffset: p.next && advance > 0 ? requestedOffset + advance : null,
  };
}
function validId(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z\d]{22}$/.test(v);
}
function checkedId(v: unknown) {
  if (!validId(v)) throw Error("Invalid Spotify item.");
  return v;
}
function checkedInt(v: unknown, max: number, label: string) {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0 || v > max)
    throw Error("Invalid Spotify " + label + ".");
  return v;
}
function checkedBool(v: unknown) {
  if (typeof v !== "boolean") throw Error("Invalid Spotify action.");
  return v;
}
export class SpotifyApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter: number = 0,
  ) {
    super(message);
  }
}

/** Only fixed operations can create an authenticated request. Pagination never follows provider-supplied URLs. */
export function createSpotifyApi(
  getToken: (forceRefresh: boolean) => Promise<string>,
  fetcher: typeof fetch = fetch,
): SpotifyCall {
  let retryAt = 0;
  async function request(
    path: string,
    method = "GET",
    args: Record<string, string> = {},
    body?: unknown,
  ) {
    const now = Date.now();
    if (now < retryAt)
      throw new SpotifyApiError(
        429,
        "Spotify is rate-limiting requests. Try again shortly.",
        Math.ceil((retryAt - now) / 1000),
      );
    const query = new URLSearchParams(args).toString();
    const url =
      "https://api.spotify.com/v1" + path + (query ? "?" + query : "");
    async function send(force: boolean) {
      const token = await getToken(force);
      return fetcher(url, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    let response = await send(false);
    if (response.status === 401) response = await send(true);
    if (response.status === 204) return undefined;
    if (response.ok) {
      const text = await response.text();
      return text ? (JSON.parse(text) as unknown) : undefined;
    }
    if (response.status === 429) {
      const delay = Math.max(
        1,
        Number(response.headers.get("Retry-After")) || 30,
      );
      retryAt = Date.now() + delay * 1000;
      throw new SpotifyApiError(
        429,
        "Spotify is busy. Try again in " + delay + " seconds.",
        delay,
      );
    }
    const detail = fields(
      fields(await response.json().catch(() => null)).error,
    );
    const reason = str(detail.reason);
    const access = path.startsWith("/playlists/")
      ? "Spotify only exposes track lists for playlists this account owns or collaborates on in development mode."
      : path.startsWith("/me/player")
        ? "Spotify declined this control. Check Premium access and the selected device."
        : "Spotify denied access. Check this account is allowed in the Spotify app dashboard and reconnect.";
    throw new SpotifyApiError(
      response.status,
      response.status === 403
        ? access
        : response.status === 401
          ? "Your Spotify session has expired. Sign in again."
          : reason === "NO_ACTIVE_DEVICE" ||
              (response.status === 404 && path.startsWith("/me/player"))
            ? "No active Spotify output. Select an available device."
            : str(detail.message) ||
              "Spotify returned error " + response.status + ".",
    );
  }

  async function call(method: SpotifyMethod, raw: unknown): Promise<unknown> {
    const a = fields(raw);
    const offset =
      a.offset === undefined ? 0 : checkedInt(a.offset, 100000, "page");
    const paging = { offset: String(offset), limit: "30" };
    const target: Record<string, string> = {};
    if (a.deviceId !== undefined) {
      if (
        typeof a.deviceId !== "string" ||
        !a.deviceId.length ||
        a.deviceId.length > 256
      )
        throw Error("Select a Spotify output.");
      target.device_id = a.deviceId;
    }
    switch (method) {
      case "me": {
        const p = fields(await request("/me"));
        return { id: str(p.id), name: str(p.display_name) || str(p.id) };
      }
      case "playlists":
        return mapPage(
          await request("/me/playlists", "GET", paging),
          playlist,
          offset,
        );
      case "playlist":
        return mapPage(
          await request(
            "/playlists/" + checkedId(a.id) + "/items",
            "GET",
            paging,
          ),
          (v, index) => contextTrack(fields(v).item ?? fields(v).track, index),
          offset,
        );
      case "liked":
        return mapPage(
          await request("/me/tracks", "GET", paging),
          (v) => track(fields(v).track),
          offset,
        );
      case "top":
        return mapPage(
          await request("/me/top/tracks", "GET", {
            ...paging,
            time_range: "short_term",
          }),
          track,
          offset,
        );
      case "recent": {
        const page = mapPage(
          await request("/me/player/recently-played", "GET", { limit: "20" }),
          (v) => track(fields(v).track),
          0,
        );
        return page.items.filter(
          (t, i, all) => all.findIndex((other) => other.id === t.id) === i,
        );
      }
      case "search": {
        const q = str(a.query).trim();
        if (!q || q.length > 300 || offset > 1000)
          throw Error("Enter a shorter search or refine the result.");
        const v = fields(
          await request("/search", "GET", {
            q,
            type: "track,playlist,album,artist",
            limit: "10",
            offset: String(offset),
          }),
        );
        return {
          tracks: mapPage(v.tracks, track, offset),
          playlists: mapPage(v.playlists, playlist, offset),
          albums: mapPage(v.albums, album, offset),
          artists: mapPage(v.artists, artist, offset),
        };
      }
      case "album":
        return mapPage(
          await request(
            "/albums/" + checkedId(a.id) + "/tracks",
            "GET",
            paging,
          ),
          contextTrack,
          offset,
        );
      case "artist":
        return mapPage(
          await request("/artists/" + checkedId(a.id) + "/albums", "GET", {
            ...paging,
            include_groups: "album,single",
          }),
          album,
          offset,
        );
      case "addToPlaylist":
        await request(
          "/playlists/" + checkedId(a.playlistId) + "/items",
          "POST",
          {},
          { uris: ["spotify:track:" + checkedId(a.trackId)] },
        );
        return;
      case "createPlaylist": {
        const name = str(a.name).trim();
        if (!name || name.length > 100)
          throw Error("Give the playlist a name of up to 100 characters.");
        const p = playlist(
          await request("/me/playlists", "POST", {}, { name, public: false }),
        );
        if (!p) throw Error("Refresh your playlists to check the result.");
        return p;
      }
      case "contains": {
        if (!Array.isArray(a.ids) || a.ids.length > 40)
          throw Error("Check at most 40 Spotify items at once.");
        if (!a.ids.length) return [];
        const result = await request("/me/library/contains", "GET", {
          uris: a.ids.map((v) => "spotify:track:" + checkedId(v)).join(","),
        });
        if (
          !Array.isArray(result) ||
          result.length !== a.ids.length ||
          !result.every((v) => typeof v === "boolean")
        )
          throw Error("Spotify returned an incomplete saved status.");
        return result;
      }
      case "save":
        await request("/me/library", checkedBool(a.saved) ? "PUT" : "DELETE", {
          uris: "spotify:track:" + checkedId(a.id),
        });
        return;
      case "playback": {
        const v = await request("/me/player");
        if (!v) return null;
        const p = fields(v);
        return {
          track: track(p.item),
          playing: p.is_playing === true,
          positionMs: num(p.progress_ms),
          device: device(p.device),
          shuffle: p.shuffle_state === true,
          repeat:
            p.repeat_state === "context" || p.repeat_state === "track"
              ? p.repeat_state
              : "off",
          timestamp: num(p.timestamp),
        };
      }
      case "devices":
        return list(fields(await request("/me/player/devices")).devices)
          .map(device)
          .filter(Boolean);
      case "queue":
        return list(fields(await request("/me/player/queue")).queue)
          .map(track)
          .filter(Boolean);
      case "play": {
        const body: Fields = {};
        if (a.playlistId !== undefined || a.albumId !== undefined) {
          body.context_uri =
            a.playlistId !== undefined
              ? "spotify:playlist:" + checkedId(a.playlistId)
              : "spotify:album:" + checkedId(a.albumId);
          if (a.contextIndex !== undefined)
            body.offset = {
              position: checkedInt(a.contextIndex, 100000, "track position"),
            };
          else if (a.trackId !== undefined)
            body.offset = { uri: "spotify:track:" + checkedId(a.trackId) };
        } else if (a.trackId !== undefined)
          body.uris = ["spotify:track:" + checkedId(a.trackId)];
        if (a.positionMs !== undefined)
          body.position_ms = checkedInt(a.positionMs, 2147483647, "position");
        await request(
          "/me/player/play",
          "PUT",
          target,
          Object.keys(body).length ? body : undefined,
        );
        return;
      }
      case "pause":
        await request("/me/player/pause", "PUT", target);
        return;
      case "next":
      case "previous":
        await request("/me/player/" + method, "POST", target);
        return;
      case "seek":
        await request("/me/player/seek", "PUT", {
          ...target,
          position_ms: String(checkedInt(a.positionMs, 2147483647, "position")),
        });
        return;
      case "transfer": {
        if (!target.device_id) throw Error("Select a Spotify output.");
        await request(
          "/me/player",
          "PUT",
          {},
          { device_ids: [target.device_id], play: checkedBool(a.play) },
        );
        return;
      }
      case "enqueue":
        await request("/me/player/queue", "POST", {
          ...target,
          uri: "spotify:track:" + checkedId(a.id),
        });
        return;
      case "shuffle":
        await request("/me/player/shuffle", "PUT", {
          ...target,
          state: String(checkedBool(a.enabled)),
        });
        return;
      case "repeat": {
        if (!["off", "track", "context"].includes(str(a.mode)))
          throw Error("Invalid repeat mode.");
        await request("/me/player/repeat", "PUT", {
          ...target,
          state: str(a.mode),
        });
        return;
      }
      case "volume":
        await request("/me/player/volume", "PUT", {
          ...target,
          volume_percent: String(checkedInt(a.percent, 100, "volume")),
        });
        return;
      default:
        throw Error("Unknown Spotify action.");
    }
  }
  return call as SpotifyCall;
}
