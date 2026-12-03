// SPDX-License-Identifier: AGPL-3.0-only
import { parseSpotifyLink } from "./core";

export const FEATURED_SPOTIFY_PLAYLIST = {
  title: "Today’s Top Hits",
  url: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
};

export const FEATURED_SPOTIFY_PLAYLISTS = [
  FEATURED_SPOTIFY_PLAYLIST,
  {
    title: "Massive Drum & Bass",
    url: "https://open.spotify.com/playlist/37i9dQZF1DX5wDmLW735Yd",
  },
  {
    title: "All New Rock",
    url: "https://open.spotify.com/playlist/37i9dQZF1DWZryfp6NSvtz",
  },
];

/** Construct the frame address from a canonical Spotify ID, never from a supplied host. */
export function spotifyEmbedUrl(input: string): string | null {
  const item = parseSpotifyLink(input);
  return item ? `https://open.spotify.com/embed/${item.kind}/${item.id}` : null;
}
