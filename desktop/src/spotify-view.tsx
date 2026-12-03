// SPDX-License-Identifier: AGPL-3.0-only
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  SpotifyProfile,
  SpotifyTrack,
} from "../../mobile/src/modules/spotify/api";
import {
  appendCatalogue,
  emptyCatalogue,
  loadCatalogue,
  type Screen,
} from "./spotify-catalog";
import { SpotifyArt, SpotifyOutputs } from "./spotify-controls";
import { SpotifyLocalLyrics } from "./spotify-local-lyrics";
import { SpotifyPlaylistEditor } from "./spotify-playlist";
import {
  spotifyCall as api,
  spotifyError,
  type SpotifyTransport,
} from "./spotify-transport";
import { SPOTIFY_PUBLISHER_CLIENT_ID } from "../../mobile/src/modules/spotify/publisher";
import {
  SpotifyConsent,
  SpotifyNoticeText,
  acceptedAccountTerms,
  forgetAccountTerms,
  rememberAccountTerms,
} from "./spotify-account-notice";
import { SpotifyPublic } from "./spotify-public";
import type { Player } from "./player";
import { clock } from "./types";
import { Icon, IconButton, Sheet } from "./ui";
import { tr } from "./language";
import "./spotify.css";

const REDIRECT = "http://127.0.0.1/spotify/callback";
const sections = [
  ["home", "Home"],
  ["playlists", "Playlists"],
  ["liked", "Liked Songs"],
  ["queue", "Queue"],
] as const;
function SignIn({ t }: { t: SpotifyTransport }) {
  const [client, setClient] = useState(
    t.session?.clientId || SPOTIFY_PUBLISHER_CLIENT_ID,
  );
  const [copied, setCopied] = useState(false);
  const [review, setReview] = useState(false);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (t.session?.clientId) {
      setClient(t.session.clientId);
      setManual(false);
    }
  }, [t.session?.clientId]);
  const waiting = t.authBusy || t.session?.loggingIn;
  return (
    <section className="sp-signin">
      <div className="sp-signin-mark">
        <Icon name="library-music" size={30} />
      </div>
      <h2>{tr("Connect your Spotify account")}</h2>
      <p>
        {tr(
          client
            ? "Browse your library, save songs and control playback here. Spotify opens once to authorise access."
            : "The public player is ready to use. To connect a personal library in this build, configure a Spotify app under Advanced.",
        )}
      </p>
      {t.error && (
        <p role="alert" className="sp-message">
          {t.error}
        </p>
      )}
      {waiting ? (
        <div className="sp-form">
          <strong>{tr("Waiting for Spotify sign-in…")}</strong>
          <button className="chip" onClick={() => void t.cancel()}>
            Cancel sign-in
          </button>
        </div>
      ) : (
        <form
          className="sp-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (client) {
              if (acceptedAccountTerms(client)) void t.login(client);
              else setReview(true);
            }
          }}
        >
          <details
            open={manual}
            onToggle={(e) => setManual(e.currentTarget.open)}
          >
            <summary>{tr("Advanced · use your own Spotify app")}</summary>
            <p>
              {tr(
                "Create a Web API app in your Spotify dashboard, add the redirect URI below and copy its public Client ID.",
              )}
            </p>
            <button
              className="sp-link"
              type="button"
              onClick={() =>
                void window.music
                  .spotifySetup("dashboard")
                  .catch((e) => t.setError(spotifyError(e)))
              }
            >
              Open developer dashboard <Icon name="open-in-new" size={14} />
            </button>
            <label>
              {tr("Redirect URI")}
              <span className="sp-copy">
                <input
                  readOnly
                  value={REDIRECT}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(REDIRECT)
                      .then(() => setCopied(true))
                      .catch(() =>
                        t.setError(
                          "Select the redirect URI and copy it manually.",
                        ),
                      );
                  }}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </span>
            </label>
            <label>
              {tr("Public Client ID")}
              <input
                placeholder="32-character Client ID"
                maxLength={32}
                autoComplete="off"
                spellCheck={false}
                value={client}
                onChange={(e) => setClient(e.target.value.trim())}
              />
            </label>
            <small>
              {tr(
                "For a development app, Spotify may require your account to be on its access list.",
              )}
            </small>
          </details>
          {(client || manual) && (
            <button
              className="primary sp-signin-button"
              disabled={!/^[a-f\d]{32}$/i.test(client)}
            >
              Sign in with Spotify <Icon name="north-east" size={16} />
            </button>
          )}
        </form>
      )}
      {review && (
        <SpotifyConsent
          close={() => setReview(false)}
          accept={() => {
            rememberAccountTerms(client);
            setReview(false);
            void t.login(client);
          }}
        />
      )}
    </section>
  );
}
function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sp-shelf">
      <h2>{title}</h2>
      <div className="sp-grid">{children}</div>
    </section>
  );
}
export function SpotifyPage({
  transport: t,
  local,
  visible,
}: {
  transport: SpotifyTransport;
  local: Player;
  visible: boolean;
}) {
  const [profile, setProfile] = useState<SpotifyProfile>();
  const [screen, setScreen] = useState<Screen>({ kind: "home" });
  const trail = useRef<Screen[]>([]);
  const [catalog, setCatalog] = useState(emptyCatalogue);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pageError, setPageError] = useState("");
  const [notice, setNotice] = useState("");
  const [sheet, setSheet] = useState<"account" | "new" | null>(null);
  const [actionTrack, setActionTrack] = useState<SpotifyTrack>();
  const [editTrack, setEditTrack] = useState<SpotifyTrack>();
  const section = useRef<HTMLElement>(null);
  const pageId = useRef(0);
  const likePending = useRef(new Set<string>());
  const [likeBusy, setLikeBusy] = useState<string[]>([]);
  const signed = t.session?.authenticated;
  useLayoutEffect(() => {
    section.current?.closest("main")?.scrollTo(0, 0);
  }, [screen, signed]);
  async function load(append = false) {
    const id = ++pageId.current;
    setLoading(true);
    setPageError("");
    try {
      const next = await loadCatalogue(screen, append ? catalog.next || 0 : 0);
      if (id !== pageId.current) return;
      setCatalog((older) =>
        append ? appendCatalogue(older, next, screen.kind) : next,
      );
      setPageError(next.warning);
      const ids = [
        ...new Set([...next.tracks, ...next.recent].map((row) => row.id)),
      ];
      if (screen.kind === "liked") {
        setLiked((prior) => ({
          ...prior,
          ...Object.fromEntries(ids.map((key) => [key, true])),
        }));
      } else if (ids.length) {
        for (let i = 0; i < ids.length && id === pageId.current; i += 40) {
          const batch = ids.slice(i, i + 40);
          const saved = await api("contains", { ids: batch });
          if (id === pageId.current)
            setLiked((prior) => ({
              ...prior,
              ...Object.fromEntries(batch.map((key, n) => [key, saved[n]])),
            }));
        }
      }
    } catch (e) {
      if (id === pageId.current) setPageError(spotifyError(e));
    } finally {
      if (id === pageId.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!signed) {
      setProfile(undefined);
      setScreen({ kind: "home" });
      setCatalog(emptyCatalogue());
      setLiked({});
      setSheet(null);
      setNotice("");
      setQuery("");
      return;
    }
    let current = true;
    void api("me", undefined)
      .then((p) => {
        if (current) setProfile(p);
      })
      .catch((e) => {
        if (current) setPageError(spotifyError(e));
      });
    return () => {
      current = false;
    };
  }, [signed]);
  useEffect(() => {
    if (!signed || !visible) return;
    setCatalog(emptyCatalogue());
    void load();
    return () => {
      ++pageId.current;
    };
  }, [screen, signed, visible, refreshKey]);
  useEffect(() => {
    if (!visible) {setSheet(null);setEditTrack(undefined);setActionTrack(undefined);t.setOutputs(false);}
  }, [visible]);
  function navigate(next: Screen, push = true) {
    if (push) trail.current.push(screen);
    else trail.current = [];
    setNotice("");
    setScreen(next);
  }
  async function toggle(track: SpotifyTrack) {
    if (likePending.current.has(track.id)) return;
    likePending.current.add(track.id);
    setLikeBusy([...likePending.current]);
    const saved = !liked[track.id];
    try {
      await api("save", { id: track.id, saved });
      setLiked((prior) => ({ ...prior, [track.id]: saved }));
      if (!saved && screen.kind === "liked")
        setCatalog((prev) => ({
          ...prev,
          tracks: prev.tracks.filter((row) => row.id !== track.id),
          next: prev.next === null ? null : Math.max(0, prev.next - 1),
        }));
    } catch (e) {
      setPageError(spotifyError(e));
    } finally {
      likePending.current.delete(track.id);
      setLikeBusy([...likePending.current]);
    }
  }
  function rows(tracks: SpotifyTrack[], heading = "") {
    if (!tracks.length) return null;
    return (
      <section className="sp-tracks">
        {heading && <h2>{heading}</h2>}
        <ul>
          {tracks.map((track, i) => {
            const current = t.playback?.track?.id === track.id;
            return (
              <li key={track.id + ":" + i} data-current={current}>
                <button
                  className="sp-song"
                  disabled={t.busy || !track.playable}
                  aria-label={"Play " + track.title}
                  onClick={() =>
                    void t.command("play", {
                      trackId: track.id,
                      ...(screen.kind === "playlist"
                        ? {
                            playlistId: screen.item.id,
                            contextIndex: track.contextIndex,
                          }
                        : screen.kind === "album"
                          ? {
                              albumId: screen.item.id,
                              contextIndex: track.contextIndex,
                            }
                          : {}),
                    })
                  }
                >
                  <SpotifyArt url={track.cover} />
                  <span>
                    <strong>{track.title}</strong>
                    <small>{track.artist}</small>
                  </span>
                </button>
                <span className="sp-track-time">
                  {clock(track.durationMs / 1000)}
                </span>
                <IconButton
                  icon={liked[track.id] ? "favorite-filled" : "favorite"}
                  label={
                    (liked[track.id]
                      ? "Remove from Liked Songs: "
                      : "Save to Liked Songs: ") + track.title
                  }
                  size={17}
                  active={!!liked[track.id]}
                  disabled={likeBusy.includes(track.id) || loading}
                  onClick={() => void toggle(track)}
                />
                <IconButton
                  icon="more-horiz"
                  label={"More for " + track.title}
                  onClick={() => setActionTrack(track)}
                />
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  if (!signed)
    return (
      <div className="spotify-page">
        <SpotifyPublic local={local} />
        <SignIn t={t} />
      </div>
    );
  const detail =
    screen.kind === "album" ||
    screen.kind === "artist" ||
    screen.kind === "playlist"
      ? screen
      : undefined;
  const title =
    detail?.item.title ||
    (screen.kind === "search"
      ? "Search results"
      : sections.find((s) => s[0] === screen.kind)?.[1] || "");
  const empty =
    !catalog.tracks.length &&
    !catalog.recent.length &&
    !catalog.playlists.length &&
    !catalog.artists.length &&
    !catalog.albums.length;
  const emptyText =
    screen.kind === "search"
      ? "No Spotify matches for this search."
      : screen.kind === "queue"
        ? "Your Spotify queue is empty."
        : screen.kind === "liked"
          ? "Songs you like on Spotify appear here."
          : screen.kind === "playlist" && !screen.item.canBrowse
            ? "Spotify limits track listings for this playlist. You can still play it as a playlist."
            : screen.kind === "home"
              ? "Your playlists and listening history will appear here. Search for a song to begin."
              : "There are no items to show.";
  return (
    <section
      ref={section}
      className="spotify-page"
      aria-label="Spotify library and player"
    >
      <div className="sp-topline">
        <form
          className="sp-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) navigate({ kind: "search", query: query.trim() });
          }}
        >
          <Icon name="search" size={18} />
          <input
            aria-label="Search Spotify"
            placeholder="Songs, artists, albums and playlists"
            type="search"
            value={query}
            maxLength={250}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            disabled={!query.trim()}
            title="Search Spotify"
            aria-label="Submit Spotify search"
          >
            <Icon name="nothing-arrow-right" size={19} />
          </button>
        </form>
        <button className="chip" onClick={() => setSheet("account")}>
          <Icon name="artist" size={15} />
          {profile?.name || "Account"}
        </button>
      </div>
      <div className="sp-nav">
        <nav aria-label="Spotify sections">
          {sections.map(([kind, name]) => (
            <button
              key={kind}
              aria-pressed={screen.kind === kind}
              onClick={() => navigate({ kind }, false)}
            >
              {tr(name)}
            </button>
          ))}
        </nav>
        <button className="sp-devices" onClick={() => t.setOutputs(true)}>
          <Icon name="graphic-eq" size={16} />
          {t.devices.find((device) => device.id === t.deviceId)?.name ||
            "Choose output"}
        </button>
      </div>
      {t.error && (
        <p className="sp-message" role="alert">
          {t.error}{" "}
          <button
            className="sp-link"
            onClick={() => {
              t.setOutputs(true);
              t.setError("");
            }}
          >
            Outputs
          </button>
        </p>
      )}
      {pageError && (
        <p className="sp-message" role="alert">
          {pageError}{" "}
          <button
            className="sp-link"
            onClick={() => setRefreshKey((n) => n + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="sp-message">
          {notice}
        </p>
      )}
      {detail ? (
        <header className="sp-detail">
          <IconButton
            icon="arrow-back"
            label="Back in Spotify"
            onClick={() => setScreen(trail.current.pop() || { kind: "home" })}
          />
          <SpotifyArt
            url={detail.item.cover}
            icon={detail.kind === "artist" ? "artist" : "album"}
          />
          <div>
            <small>
              {tr(
                detail.kind === "album"
                  ? "Album"
                  : detail.kind === "playlist"
                    ? "Playlist"
                    : "Artist",
              )}
            </small>
            <h2>{title}</h2>
            <p>
              {detail.kind === "playlist"
                ? detail.item.owner
                : detail.kind === "album"
                  ? detail.item.artist
                  : ""}
            </p>
          </div>
          {detail.kind !== "artist" && (
            <button
              className="primary"
              disabled={t.busy}
              onClick={() =>
                void t.command(
                  "play",
                  detail.kind === "album"
                    ? { albumId: detail.item.id }
                    : { playlistId: detail.item.id },
                )
              }
            >
              Play {detail.kind}
            </button>
          )}
        </header>
      ) : (
        screen.kind !== "home" && (
          <header className="sp-section-title">
            <h2>{title}</h2>
            {screen.kind === "playlists" && (
              <button className="chip" onClick={() => setSheet("new")}>
                <Icon name="add" size={15} /> New playlist
              </button>
            )}
          </header>
        )
      )}
      {!t.deviceId && !t.refreshing && (
        <button className="sp-output-prompt" onClick={() => t.setOutputs(true)}>
          <Icon name="graphic-eq" size={22} />
          <span>
            <strong>Set up playback</strong>
            <small>
              Choose a Spotify Connect device or listen on this computer.
            </small>
          </span>
          <Icon name="keyboard-arrow-right" size={16} />
        </button>
      )}
      {catalog.playlists.length > 0 && (
        <Shelf title={screen.kind === "home" ? "Your playlists" : "Playlists"}>
          {catalog.playlists.map((item) => (
            <button
              key={item.id}
              className="sp-tile"
              onClick={() => navigate({ kind: "playlist", item })}
            >
              <SpotifyArt url={item.cover} icon="queue-music" />
              <strong>{item.title}</strong>
              <small>{item.owner || "Spotify playlist"}</small>
            </button>
          ))}
        </Shelf>
      )}
      {catalog.artists.length > 0 && (
        <Shelf title="Artists">
          {catalog.artists.map((item) => (
            <button
              key={item.id}
              className="sp-tile"
              onClick={() => navigate({ kind: "artist", item })}
            >
              <SpotifyArt url={item.cover} icon="artist" />
              <strong>{item.title}</strong>
            </button>
          ))}
        </Shelf>
      )}
      {catalog.albums.length > 0 && (
        <Shelf title="Albums">
          {catalog.albums.map((item) => (
            <button
              key={item.id}
              className="sp-tile"
              onClick={() => navigate({ kind: "album", item })}
            >
              <SpotifyArt url={item.cover} icon="album" />
              <strong>{item.title}</strong>
              <small>{item.artist}</small>
            </button>
          ))}
        </Shelf>
      )}
      {rows(
        catalog.tracks,
        screen.kind === "home"
          ? "Your top tracks"
          : screen.kind === "search"
            ? "Songs"
            : "",
      )}
      {rows(catalog.recent, "Recently played")}
      {loading && (
        <p role="status" className="muted">
          Loading Spotify…
        </p>
      )}
      {!loading && empty && !pageError && (
        <p className="sp-empty">{tr(emptyText)}</p>
      )}
      {catalog.next !== null && (
        <button
          className="chip"
          disabled={loading}
          onClick={() => void load(true)}
        >
          Load more
        </button>
      )}
      {t.outputs && (
        <Sheet title="Spotify outputs" close={() => t.setOutputs(false)}>
          <SpotifyOutputs t={t} />
        </Sheet>
      )}
      {sheet === "account" && (
        <Sheet title="Spotify account" close={() => setSheet(null)}>
          <div className="sp-form">
            <strong>{profile?.name || "Signed in to Spotify"}</strong>
            <p>
              {t.session?.persistent
                ? "This device remembers your sign-in."
                : "Your sign-in lasts for this session. A system keyring enables remembered sign-in."}
            </p>
            <button
              className="secondary"
              onClick={() =>
                void window.music
                  .spotifySetup("permissions")
                  .catch((e) => t.setError(spotifyError(e)))
              }
            >
              Manage Spotify permissions
            </button>
            <details>
              <summary>Spotify account terms and privacy</summary>
              <SpotifyNoticeText />
            </details>
            <button
              className="chip"
              onClick={() => {
                forgetAccountTerms();
                setSheet(null);
                void t.disconnect();
              }}
            >
              Disconnect Spotify
            </button>
          </div>
        </Sheet>
      )}
      {actionTrack && (
        <Sheet
          title={actionTrack.title}
          close={() => setActionTrack(undefined)}
        >
          <div className="sp-form">
            <p>
              {actionTrack.artist} · {actionTrack.album}
            </p>
            <SpotifyLocalLyrics
              key={actionTrack.id}
              track={actionTrack}
              library={local}
            />
            <button
              className="secondary"
              disabled={t.busy}
              onClick={async () => {
                if (await t.command("enqueue", { id: actionTrack.id })) {
                  setActionTrack(undefined);
                  setNotice("Added to the Spotify queue.");
                  if (screen.kind === "queue") setRefreshKey((k) => k + 1);
                } else setActionTrack(undefined);
              }}
            >
              Add to queue
            </button>
            <button
              className="secondary"
              onClick={() => {
                setEditTrack(actionTrack);
                setActionTrack(undefined);
              }}
            >
              Add to playlist
            </button>
            <button
              className="chip"
              onClick={() =>
                void window.music
                  .spotifyTrackPage(actionTrack.id)
                  .catch((e) => setPageError(spotifyError(e)))
              }
            >
              View on Spotify <Icon name="open-in-new" size={14} />
            </button>
          </div>
        </Sheet>
      )}
      {(sheet === "new" || editTrack) && (
        <SpotifyPlaylistEditor
          track={editTrack}
          userId={profile?.id || ""}
          close={() => {
            setEditTrack(undefined);
            setSheet(null);
          }}
          done={(p) => {
            setEditTrack(undefined);
            setSheet(null);
            setNotice(
              editTrack
                ? "Added to " + p.title + "."
                : "Created " + p.title + ".",
            );
            if (screen.kind === "playlists" || screen.kind === "playlist")
              setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </section>
  );
}
