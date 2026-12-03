// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { getLyric } from "@missingcore/react-native-metadata-retriever";
import { useQuery } from "@tanstack/react-query";
import { and, eq, sql } from "drizzle-orm";
import { File } from "expo-file-system";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import { db } from "~/db";
import { lyrics, tracks } from "~/db/schema";
import { getSafeUri } from "~/utils/string";
import type { SpotifyTrack } from "./api";
import { LYRIC_DURATION_TOLERANCE, readLocalLyrics } from "./local-lyrics";

async function lookup(track: SpotifyTrack) {
  const duration = track.durationMs / 1000;
  const rows = await db.query.tracks.findMany({
    columns: {
      id: true,
      uri: true,
      name: true,
      duration: true,
      rawArtistName: true,
    },
    with: { tracksToArtists: { columns: { artistName: true } } },
    where: and(
      sql`not exists (select 1 from music_sync_unavailable where local_id = ${tracks.id})`,
      duration > 0
        ? sql`(${tracks.duration} <= 0 or ${tracks.duration} between ${duration - LYRIC_DURATION_TOLERANCE} and ${duration + LYRIC_DURATION_TOLERANCE})`
        : undefined,
    ),
  });
  return readLocalLyrics(
    track,
    rows.map((row) => ({
      id: row.id,
      uri: row.uri,
      title: row.name,
      duration: row.duration,
      artist:
        row.tracksToArtists.map((credit) => credit.artistName).join(", ") ||
        row.rawArtistName ||
        "",
    })),
    async ({ id, uri }) => {
      const saved = await db.query.lyrics.findFirst({
        columns: { lyricText: true },
        where: eq(lyrics.trackId, id),
      });
      if (saved?.lyricText.trim()) return saved.lyricText;
      const embedded = await getLyric(uri).catch(() => null);
      if (embedded?.trim()) return embedded;
      if (!uri.startsWith("file:///")) return null;
      const stem = uri.replace(/\.[^./]+$/, "");
      const file = new File(getSafeUri(stem + ".lrc"));
      if (file.exists && file.size <= 2 * 1024 * 1024) return file.text();
      return null;
    },
  );
}

export function SpotifyLocalLyrics({ track }: { track: SpotifyTrack }) {
  const [open, setOpen] = useState(false);
  const lyrics = useQuery({
    queryKey: [
      "spotify-local-lyrics",
      track.id,
      track.title,
      track.artist,
      track.durationMs,
    ],
    queryFn: () => lookup(track),
    enabled: open,
    staleTime: 0,
    retry: false,
    networkMode: "always",
  });
  return (
    <>
      <Button
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
      >
        <Text>Lyrics from your library</Text>
      </Button>
      {open && (
        <Text selectable accessibilityLiveRegion="polite">
          {lyrics.isError
            ? "Could not read lyrics from your local library."
            : (lyrics.data ?? "Reading local lyrics…")}
        </Text>
      )}
    </>
  );
}
