// SPDX-License-Identifier: AGPL-3.0-only

const PLAYER = "https://open.spotify.com";
const kinds = [
  "track",
  "album",
  "artist",
  "playlist",
  "episode",
  "show",
] as const;
type Kind = (typeof kinds)[number];
export type SpotifyPin = { url: string; title: string; kind: Kind; id: string };
/** Rebuild from a recognised Spotify identifier, dropping trackers, fragments and locale prefixes. */
export function parseSpotifyLink(
  input: string,
): { url: string; kind: Kind; id: string } | null {
  if (typeof input !== "string" || input.length > 2048) return null;
  const raw = input.trim();
  let segments: string[];
  if (raw.startsWith("spotify:")) {
    segments = raw.slice(8).split(":");
  } else {
    try {
      const u = new URL(raw);
      if (
        u.protocol !== "https:" ||
        u.host !== "open.spotify.com" ||
        u.username ||
        u.password
      )
        return null;
      segments = u.pathname
        .replace(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?/i, "")
        .replace(/\/$/, "")
        .split("/");
    } catch {
      return null;
    }
  }
  const [kind, id] = segments;
  if (
    segments.length !== 2 ||
    !kind ||
    !kinds.includes(kind as Kind) ||
    !id ||
    !/^[A-Za-z0-9]{22}$/.test(id)
  )
    return null;
  return { url: PLAYER + "/" + kind + "/" + id, kind: kind as Kind, id };
}

export function addSpotifyPin(
  pins: SpotifyPin[],
  input: string,
  title: string,
): SpotifyPin[] {
  const target = parseSpotifyLink(input);
  if (!target)
    throw Error(
      "Paste a Spotify track, album, artist, playlist, show or episode link.",
    );
  const name =
    title.trim().slice(0, 100) || pins.find((p) => p.url === target.url)?.title;
  if (!name) throw Error("Give this shortcut a name.");
  return [
    { ...target, title: name },
    ...pins.filter((p) => p.url !== target.url),
  ].slice(0, 50);
}

export function readSpotifyPins(value: unknown): SpotifyPin[] {
  if (!Array.isArray(value)) return [];
  const result: SpotifyPin[] = [];
  for (const entry of value) {
    if (typeof entry?.url !== "string" || typeof entry?.title !== "string")
      continue;
    const target = parseSpotifyLink(entry.url);
    const title = entry.title.trim().slice(0, 100);
    if (title && target && !result.some((p) => p.url === target.url))
      result.push({ ...target, title });
    if (result.length === 50) break;
  }
  return result;
}
