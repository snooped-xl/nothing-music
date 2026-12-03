// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import type {
  SpotifyPlaylist,
  SpotifyTrack,
} from "../../mobile/src/modules/spotify/api";
import { spotifyCall as api, spotifyError } from "./spotify-transport";
import { Sheet } from "./ui";
import { tr } from "./language";

export function SpotifyPlaylistEditor({
  track,
  userId,
  close,
  done,
}: {
  track?: SpotifyTrack;
  userId: string;
  close(): void;
  done(playlist: SpotifyPlaylist): void;
}) {
  const [lists, setLists] = useState<SpotifyPlaylist[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(!track);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  async function more(start: number) {
    setBusy(true);
    setError("");
    try {
      const page = await api("playlists", { offset: start });
      if (!active.current) return;
      setLists((prior) => [
        ...new Map(
          [
            ...prior,
            ...page.items.filter(
              (p) => p.ownerId === userId || p.collaborative,
            ),
          ].map((p) => [p.id, p]),
        ).values(),
      ]);
      setOffset(page.nextOffset);
    } catch (e) {
      if (active.current) setError(spotifyError(e));
    } finally {
      if (active.current) setBusy(false);
    }
  }
  useEffect(() => {
    active.current = true;
    if (track) void more(0);
    return () => {
      active.current = false;
    };
  }, []);
  async function write(selected?: SpotifyPlaylist) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const playlist =
        selected ?? (await api("createPlaylist", { name: name.trim() }));
      // Keep a successfully created playlist selectable if the subsequent add fails.
      if (!selected && track && active.current) {
        setLists((old) => [playlist, ...old]);
        setCreating(false);
      }
      if (track)
        await api("addToPlaylist", {
          playlistId: playlist.id,
          trackId: track.id,
        });
      if (active.current) done(playlist);
    } catch (e) {
      if (active.current) setError(spotifyError(e));
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <Sheet
      title={tr(creating ? "New private playlist" : "Add to Spotify playlist")}
      close={close}
    >
      {track && (
        <p>
          {track.title} · {track.artist}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {creating ? (
        <form
          className="sp-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) void write();
          }}
        >
          <label>
            {tr("Playlist name")}
            <input
              required
              autoFocus
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !name.trim()}>
            {tr(track ? "Create and add song" : "Create playlist")}
          </button>
        </form>
      ) : (
        <div className="sp-form">
          {lists.map((p) => (
            <button
              key={p.id}
              className="secondary"
              disabled={busy}
              onClick={() => void write(p)}
            >
              {p.title}
            </button>
          ))}
          {!busy && !lists.length && (
            <p className="muted">{tr("No editable playlists on this page.")}</p>
          )}
          {offset !== null && (
            <button
              className="chip"
              disabled={busy}
              onClick={() => void more(offset)}
            >
              {tr("Load playlists")}
            </button>
          )}
          <button
            className="primary"
            disabled={busy}
            onClick={() => setCreating(true)}
          >
            {tr("Create a private playlist")}
          </button>
        </div>
      )}
    </Sheet>
  );
}
