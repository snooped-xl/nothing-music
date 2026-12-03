// SPDX-License-Identifier: AGPL-3.0-only
import { parseLyrics } from "../lyric/helpers/parser";
import type { SpotifyTrack } from "./api";

type Recording = Pick<SpotifyTrack, "title" | "artist" | "durationMs">;
type LocalRecording = { title: string; artist: string; duration?: number };

// Local tags sometimes round durations to seconds or include encoder padding.
export const LYRIC_DURATION_TOLERANCE = 2;
const normalize = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export async function readLocalLyrics<T extends LocalRecording>(
  track: Recording,
  candidates: Iterable<T>,
  read: (match: T) => Promise<string | null | undefined>,
): Promise<string> {
  const title = normalize(track.title);
  const artist = normalize(track.artist);
  let match: T | undefined;
  if (title && artist) {
    for (const candidate of candidates) {
      if (
        normalize(candidate.title) !== title ||
        normalize(candidate.artist) !== artist
      )
        continue;
      if (
        track.durationMs > 0 &&
        candidate.duration &&
        candidate.duration > 0 &&
        Math.abs(candidate.duration - track.durationMs / 1000) >
          LYRIC_DURATION_TOLERANCE
      )
        continue;
      if (match) return "Multiple local recordings match this song.";
      match = candidate;
    }
  }
  if (!match) return "No matching recording in your local library.";
  const raw = (await read(match))?.trim();
  if (raw) {
    const parsed = parseLyrics(raw);
    const text =
      typeof parsed === "string"
        ? parsed
        : parsed
            .map((line) => line.words.map((word) => word.word).join(""))
            .join("\n");
    if (text.trim()) return text;
  }
  return "Your local recording has no saved lyrics.";
}
