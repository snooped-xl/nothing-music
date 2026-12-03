// SPDX-License-Identifier: AGPL-3.0-only
import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  createSpotifyApi,
  SpotifyApiError,
} from "../../mobile/src/modules/spotify/api";
import { refreshSpotifyToken } from "../../mobile/src/modules/spotify/oauth";
import {
  FEATURED_SPOTIFY_PLAYLISTS,
  spotifyEmbedUrl,
} from "../../mobile/src/modules/spotify/public-player";

const id = "11dFghVXANMlKmJXsNCbNl";
const song = {
  id,
  type: "track",
  name: "One song",
  artists: [{ name: "Björk" }],
};
const token = async () => "fixture";

test("the guest player only loads official embeds, including migrated links and all featured playlists", () => {
  for (const setting of FEATURED_SPOTIFY_PLAYLISTS)
    assert.match(
      spotifyEmbedUrl(setting.url)!,
      /^https:\/\/open\.spotify\.com\/embed\/playlist\/[a-zA-Z0-9]{22}$/,
    );
  const url = "https://open.spotify.com/embed/track/" + id;
  assert.equal(spotifyEmbedUrl("spotify:track:" + id), url);
  assert.equal(
    spotifyEmbedUrl("https://open.spotify.com/intl-de/track/" + id + "?si=abc"),
    url,
  );
  for (const invalid of [
    "javascript:alert(1)",
    "https://example.com/track/" + id,
    "https://open.spotify.com/a/../other/" + id,
    "spotify:track:/",
  ])
    assert.equal(spotifyEmbedUrl(invalid), null);
});

test("playlist pages accept both track wrappers and paginate over unavailable rows", async () => {
  const client = createSpotifyApi(token, async (input) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.spotify.com");
    assert.equal(url.pathname, "/v1/playlists/" + id + "/items");
    assert.equal(url.searchParams.get("offset"), "30");
    return Response.json({
      items: [
        { item: song },
        { item: null },
        { track: { ...song, id: id.split("").reverse().join("") } },
        { item: { ...song, is_local: true } },
      ],
      limit: 30,
      next: "https://example.com/untrusted",
    });
  });
  const page = await client("playlist", { id, offset: 30 });
  assert.deepEqual(
    page.items.map((item) => item.artist),
    ["Björk", "Björk"],
  );
  assert.deepEqual(
    page.items.map((item) => item.contextIndex),
    [30, 32],
  );
  assert.equal(page.nextOffset, 60);
});

test("search encodes Unicode and handles null playlist results", async () => {
  const query = "Björk / 池 & #";
  const client = createSpotifyApi(token, async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("q"), query);
    assert.equal(url.searchParams.get("limit"), "10");
    return Response.json({
      tracks: { items: [song] },
      playlists: { items: [null] },
    });
  });
  const result = await client("search", { query });
  assert.equal(result.tracks.items[0].id, id);
  assert.deepEqual(result.playlists.items, []);
});

test("liking, appending to a playlist, and playing an album use Spotify URIs", async () => {
  const sent: { url: URL; init?: RequestInit }[] = [];
  const client = createSpotifyApi(token, async (input, init) => {
    sent.push({ url: new URL(String(input)), init });
    return new Response(null, { status: 204 });
  });
  await client("save", { id, saved: true });
  await client("save", { id, saved: false });
  await client("addToPlaylist", { playlistId: id, trackId: id });
  await client("play", { deviceId: "room", albumId: id, trackId: id });
  await client("play", { deviceId: "room" });
  assert.deepEqual(
    sent.map((entry) => entry.init?.method),
    ["PUT", "DELETE", "POST", "PUT", "PUT"],
  );
  assert.equal(sent[0].url.pathname, "/v1/me/library");
  assert.equal(sent[0].url.searchParams.get("uris"), "spotify:track:" + id);
  assert.deepEqual(JSON.parse(String(sent[2].init?.body)), {
    uris: ["spotify:track:" + id],
  });
  assert.deepEqual(JSON.parse(String(sent[3].init?.body)), {
    context_uri: "spotify:album:" + id,
    offset: { uri: "spotify:track:" + id },
  });
  assert.equal(sent[3].url.searchParams.get("device_id"), "room");
  assert.equal(sent[4].init?.body, undefined);
  await assert.rejects(client("play", { trackId: "../wrong" }));
  await assert.rejects(client("volume", { percent: 101 }));
  assert.equal(sent.length, 5);
});

test("expired tokens get one refresh and a rate limit blocks the next outbound request", async () => {
  const force: boolean[] = [];
  let calls = 0;
  const client = createSpotifyApi(
    async (refresh) => {
      force.push(refresh);
      return "fixture";
    },
    async () => {
      calls++;
      return new Response(
        null,
        calls === 1
          ? { status: 401 }
          : { status: 429, headers: { "Retry-After": "23" } },
      );
    },
  );
  await assert.rejects(
    client("playback", undefined),
    (err: unknown) => err instanceof SpotifyApiError && err.retryAfter === 23,
  );
  await assert.rejects(
    client("devices", undefined),
    (err: unknown) => err instanceof SpotifyApiError && err.status === 429,
  );
  assert.deepEqual(force, [false, true]);
  assert.equal(calls, 2);
});

test("token refresh retains the existing refresh token when Spotify omits a replacement", async () => {
  const previous = {
    accessToken: "old",
    refreshToken: "refresh",
    scope: "streaming",
    expiresAt: 0,
  };
  const result = await refreshSpotifyToken(
    "a".repeat(32),
    previous,
    async (input, init) => {
      assert.equal(String(input), "https://accounts.spotify.com/api/token");
      const form = new URLSearchParams(String(init?.body));
      assert.equal(form.get("grant_type"), "refresh_token");
      assert.equal(form.get("refresh_token"), "refresh");
      assert.equal(form.has("client_secret"), false);
      return Response.json({ access_token: "new", expires_in: 3600 });
    },
  );
  assert.equal(result.refreshToken, "refresh");
  assert.equal(result.scope, "streaming");
  assert.ok(result.expiresAt > Date.now());
});
