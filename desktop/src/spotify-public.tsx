// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import {
  parseSpotifyLink,
  readSpotifyPins,
} from "../../mobile/src/modules/spotify/core";
import {
  FEATURED_SPOTIFY_PLAYLIST,
  FEATURED_SPOTIFY_PLAYLISTS,
  spotifyEmbedUrl,
} from "../../mobile/src/modules/spotify/public-player";
import { stored } from "./types";
import { Icon } from "./ui";
import type { Player } from "./player";

export function SpotifyPublic({ local }: { local: Player }) {
  const [pins] = useState(() => readSpotifyPins(stored("spotifyPins", [])));
  const [target, setTarget] = useState(FEATURED_SPOTIFY_PLAYLIST);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const url = spotifyEmbedUrl(target.url);
  function show(href: string, title: string) {
    const item = parseSpotifyLink(href);
    if (!item) {
      setError(
        "Use a shared Spotify track, playlist, album, artist, show or episode link.",
      );
      return;
    }
    setError("");
    setTarget({ url: item.url, title });
    setLink("");
  }
  return (
    <section className="sp-public">
      <header className="sp-public-head">
        <div>
          <small>Spotify public player</small>
          <h2>{target.title}</h2>
        </div>
      </header>
      <div className="sp-presets" aria-label="Featured Spotify playlists">
        {FEATURED_SPOTIFY_PLAYLISTS.map((playlist, i) => (
          <button
            key={playlist.url}
            aria-pressed={target.url === playlist.url}
            onClick={() => {
              setError("");
              setTarget(playlist);
            }}
          >
            <Icon
              name={["bar-chart-4-bars", "graphic-eq", "album"][i]}
              size={15}
            />
            {playlist.title}
          </button>
        ))}
      </div>
      {local.playing ? (
        <button className="sp-output-prompt" onClick={() => local.pause()}>
          <Icon name="play-arrow-filled" />
          <span>
            <strong>Listen here</strong>
            <small>Pause local playback and show the Spotify player.</small>
          </span>
        </button>
      ) : (
        url && (
          <iframe
            key={attempt}
            src={url}
            title={"Spotify player · " + target.title}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )
      )}
      <div className="sp-public-note">
        <span>
          Spotify selects full tracks or previews based on the player, account
          and region.
        </span>
        <button className="sp-link" onClick={() => setAttempt((n) => n + 1)}>
          Reload player
        </button>
      </div>
      <form
        className="sp-search"
        onSubmit={(e) => {
          e.preventDefault();
          show(link, "Your selection");
        }}
      >
        <Icon name="library-music" size={17} />
        <input
          aria-label="Spotify link"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          maxLength={2048}
          placeholder="Paste a Spotify song, album or playlist link"
        />
        <button className="chip" disabled={!link.trim()}>
          Load player
        </button>
      </form>
      {error && (
        <p role="alert" className="sp-message">
          {error}
        </p>
      )}
      {pins.length > 0 && (
        <label className="sp-pins">
          Previously pinned{" "}
          <select
            value={pins.some((p) => p.url === target.url) ? target.url : ""}
            onChange={(e) => {
              const p = pins.find((item) => item.url === e.target.value);
              if (p) show(p.url, p.title);
            }}
          >
            <option value="">Select a link</option>
            {pins.map((p) => (
              <option key={p.url} value={p.url}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
