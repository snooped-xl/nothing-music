// SPDX-License-Identifier: AGPL-3.0-only
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Sidebar, TitleBar, tabs, useSidebar } from "./chrome";
import { createRoot } from "react-dom/client";
import { artistKey } from "../../mobile/src/modules/library-sync/model";
import { applyPalette, ThemeFiles } from "./theme";
import { FadingArtwork } from "./fading-artwork";
import { useCoverPalette, usePlaybackTheme } from "./sleeve";
import { readBackup, type Backup } from "./backup";
import { Player } from "./player";
import { VINYL_BACKGROUNDS } from "../../mobile/src/modules/vinyl-visuals";
import { BackgroundPicker, resolveBackground } from "./vinyl-background";
import {
  NowPlaying,
  Disc,
  Equalizer,
  defaultAppearance,
  type Appearance,
} from "./now-playing";
import { Cover, Icon, IconButton, Sheet, Action } from "./ui";
import { SyncView } from "./sync-view";
import { SpotifyPage } from "./spotify-view";
import { useSpotifyTransport } from "./spotify-transport";
import { SpotifyControls } from "./spotify-controls";
import {
  stored,
  save,
  clock,
  coverURL,
  artistNames,
  type Track,
  type View,
} from "./types";
import "./style.css";
import { useLanguage, languageNames, tr } from "./language";

const player = new Player();
const groups = ["Albums", "Artists", "Genres", "Folders"];
function labels(t: Track, section: string, separators: string[]) {
  if (section === "Artists") {
    let names = artistNames(t);
    for (const sep of separators)
      names = names.flatMap((n) =>
        n
          .split(sep)
          .map((v) => v.trim())
          .filter(Boolean),
      );
    return names;
  }
  if (section === "Genres")
    return t.genres?.length ? t.genres : ["Unknown genre"];
  if (section === "Folders") return [t.folder || "Unavailable"];
  return [t.album || "Unknown album"];
}
function titleOf(section: string, name: string) {
  return section === "Folders"
    ? name.split("/").filter(Boolean).at(-1) || name
    : name;
}
type Route = { section: string; name?: string };
type Modal =
  | "bulk-playlist"
  | "filters"
  | "language"
  | "provider"
  | "effects"
  | "appearance"
  | "backgrounds"
  | "sleep"
  | "menu"
  | "metadata"
  | "details"
  | "create"
  | "rename"
  | "delete"
  | "list-delete"
  | "membership"
  | "save-queue"
  | "backup"
  | "restore"
  | "recap"
  | "clear-queue"
  | null;
function App() {
  const { language, setLanguage } = useLanguage();
  const sidebar = useSidebar();
  const p = player;
  useSyncExternalStore(p.subscribe, p.snapshot);
  const [data, setData] = useState<View>();
  const latest = useRef("");
  const sequence = useRef(0);
  const [appearance, setAppearance] = useState<Appearance>(() => ({
    ...defaultAppearance,
    ...stored("appearance", {}),
  }));
  const [route, setRoute] = useState<Route>(() => {
    const section = stored<string>("openTab", "Home");
    if (section !== "YouTube Music") return { section };
    save("openTab", "Home");
    return { section: "Home" };
  });
  const [openedSpotify, setOpenedSpotify] = useState(route.section === "Spotify");
  useEffect(() => {
    if (route.section === "Spotify") setOpenedSpotify(true);
  }, [route.section]);
  const spotify = useSpotifyTransport(route.section === "Spotify", p);
  const spotifyTransport = useRef(spotify);
  spotifyTransport.current = spotify;
  const trail = useRef<Route[]>([]);
  const [modal, setModal] = useState<Modal>(null),
    [target, setTarget] = useState(""),
    [input, setInput] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState("");
  const [sort, setSort] = useState(stored("sort", "Title")),
    [descending, setDescending] = useState(stored("descending", false));
  const [limit, setLimit] = useState(150),
    [localArtVersion, setVersion] = useState(stored("artVersion", 0));
  const version = Math.max(localArtVersion, data?.artworkRevision ?? 0);
  const coverHash = p.track?.hash;
  const sleeve = useCoverPalette(coverHash ? coverURL(coverHash, version) + "&record=1" : undefined);
  usePlaybackTheme(p.themePlaying, sleeve);
  const [compact, setCompact] = useState(false),
    [recapDays, setRecapDays] = useState(30);
  const [listModalReturn, setListModalReturn] = useState(false);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const toggleSelected = (id: string) =>
    setSelection((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next.size ? next : null;
    });
  function bulk(action: string, value?: boolean, playlist?: string) {
    if (!selection) return;
    void edit("bulk", action, { value, playlist, ids: [...selection] });
    setModal(null);
    setSelection(null);
  }
  const [provider, setProvider] = useState(
    () =>
      stored<import("./providers").Provider>("lyricProvider", {
        name: "",
        endpoint: "",
        field: "",
        headers: "",
      }) ?? { name: "", endpoint: "", field: "", headers: "" },
  );
  const [draft, setDraft] = useState({
    title: "",
    artist: "",
    album: "",
    albumArtist: "",
    genres: "",
    disc: "",
    number: "",
    year: "",
  });
  const [background, setBackground] = useState(false);
  useEffect(() => {
    window.music.background().then(setBackground);
    return window.music.onTransport((action) => {
      const remote = spotifyTransport.current;
      if (remote.engaged && !p.playing) {
        if (action === "toggle") void remote.command(remote.playback?.playing ? "pause" : "play", {});
        if (action === "previous" || action === "next") void remote.command(action, {});
        return;
      }
      if (action === "toggle") p.toggle();
      else if (action === "previous") p.next(-1);
      else if (action === "next") p.next(1);
    });
  }, []);
  const backupFile = useRef<HTMLInputElement>(null),
    backupData = useRef<Backup | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const sec = route.section,
    name = route.name;
  const track = target ? data?.tracks.find((t) => t.id === target) : p.track;
  const list =
    sec === "Playlists" && name
      ? data?.playlists.find((x) => x.id === name)
      : undefined;
  const [filters, setFilters] = useState(() =>
    stored("viewFilters", { seconds: 0, blocked: "", separators: "" }),
  );
  const [draftFilters, setDraftFilters] = useState(filters);
  const separators = useMemo(
    () =>
      filters.separators
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [filters.separators],
  );
  const [favouriteGroups, setFavouriteGroups] = useState(() =>
    stored<string[]>("favouriteGroups", []),
  );
  const library = useMemo(() => {
    const blocked = filters.blocked
      .split("\n")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean);
    return (
      data?.tracks.filter(
        (t) =>
          !t.trash &&
          !t.hidden &&
          (t.duration ?? 0) >= filters.seconds &&
          !blocked.some((d) => t.folder === d || t.folder.startsWith(d + "/")),
      ) ?? []
    );
  }, [data, filters]);
  const historySet = useMemo(
    () => [...new Set(p.recent.map((e) => e.id))],
    [p.recent.length, p.recent[0]?.at],
  );
  function apply(view: View) {
    const signature = JSON.stringify(view);
    if (signature === latest.current) return;
    latest.current = signature;
    p.update(view);
    setData(view);
  }
  async function refresh() {
    const n = ++sequence.current;
    try {
      const view = await window.music.view();
      if (n === sequence.current) apply(view);
    } catch (e) {
      setNotice(String(e));
    }
  }
  async function run(op: () => Promise<View>) {
    ++sequence.current;
    setBusy(true);
    try {
      const view = await op();
      ++sequence.current;
      apply(view);
    } catch (e) {
      setNotice(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function attempt(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      setNotice(String(e));
    }
  }
  function edit(action: string, id: string, value?: unknown) {
    return run(() => window.music.edit(action, id, value));
  }
  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 1800);
    return () => clearInterval(id);
  }, []);
  function navigate(section: string, name?: string) {
    sidebar.dismiss();
    if (section === sec && name === route.name) return;
    setSelection(null);
    trail.current.push(route);
    setRoute({ section, name });
    setQuery("");
    setLimit(150);
    setModal(null);
  }
  function openSearch() {
    navigate("Search");
    requestAnimationFrame(() => searchBox.current?.focus());
  }
  function back() {
    setSelection(null);
    setRoute(trail.current.pop() ?? { section: "Home" });
    setModal(null);
    setQuery("");
    setLimit(150);
  }
  function menu(t: Track) {
    setTarget(t.id);
    setModal("menu");
  }
  function appearanceUpdate(values: Partial<Appearance>) {
    const next = { ...appearance, ...values };
    setAppearance(next);
    save("appearance", next);
  }
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = appearance.theme;
    el.dataset.square = String(appearance.square);
    el.dataset.font = appearance.font;
    el.dataset.body = appearance.bodyFont;
    applyPalette(appearance.palette);
    el.style.setProperty("--accent", appearance.accent);
    for (const [prop, val] of [
      ["--bg", appearance.background],
      ["--panel", appearance.panel],
    ]) {
      if (/^#(?:[a-f0-9]{3}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(val))
        el.style.setProperty(prop, val);
      else el.style.removeProperty(prop);
    }
  }, [appearance]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!compact && sidebar.overlay && e.key === "Escape") {
        e.preventDefault();
        sidebar.dismiss(true);
        return;
      }
      if (modal || document.querySelector("dialog[open]")) return;
      if (!compact && e.ctrlKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openSearch();
        return;
      }
      if (el.closest("input,textarea,select,dialog,[contenteditable=true]"))
        return;
      if (!compact && e.ctrlKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        if (!e.repeat) sidebar.toggle();
        return;
      }
      const spotifyKeys = spotify.session?.authenticated && (sec === "Spotify" || spotify.engaged) && !p.playing;
      if (e.code === "Space" && !el.closest("button")) {
        e.preventDefault();
        if (spotifyKeys) void spotify.command(spotify.playback?.playing ? "pause" : "play", {});
        else p.toggle();
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      }
      if (
        e.key === "Escape" &&
        !modal &&
        (sec === "Now playing" || sec === "Upcoming")
      )
        back();
      if (e.ctrlKey && ["ArrowRight","ArrowLeft"].includes(e.key)) {
        e.preventDefault();
        if (spotifyKeys) void spotify.command(e.key === "ArrowRight" ? "next" : "previous", {});
        else p.next(e.key === "ArrowRight" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const visible = useMemo(() => {
    let rows =
      sec === "Trash"
        ? (data?.tracks.filter((t) => t.trash) ?? [])
        : sec === "Hidden tracks"
          ? (data?.tracks.filter((t) => t.hidden && !t.trash) ?? [])
          : library;
    if (sec === "Favourites") rows = rows.filter((t) => t.favourite);
    if (groups.includes(sec) && name)
      rows = rows.filter((t) => labels(t, sec, separators).includes(name));
    if (list) {
      const map = new Map(rows.map((t) => [t.id, t]));
      rows = list.tracks.flatMap((id) => map.get(id) ?? []);
    } else if (sec === "Recently played") {
      const map = new Map(rows.map((t) => [t.id, t]));
      rows = historySet.flatMap((id) => map.get(id) ?? []);
    } else
      rows = [...rows].sort((a, b) => {
        const v =
          sort === "Duration"
            ? (a.duration ?? 0) - (b.duration ?? 0)
            : sort === "Modified"
              ? a.modified - b.modified
              : sort === "Track number"
                ? (a.disc ?? 0) - (b.disc ?? 0) ||
                  (a.number ?? 0) - (b.number ?? 0)
                : String(
                    sort === "Artist"
                      ? a.artist
                      : sort === "Album"
                        ? a.album
                        : a.title,
                  ).localeCompare(
                    String(
                      sort === "Artist"
                        ? b.artist
                        : sort === "Album"
                          ? b.album
                          : b.title,
                    ),
                    undefined,
                    { numeric: true },
                  );
        return descending ? -v : v;
      });
    const term = query.toLocaleLowerCase().trim();
    return term
      ? rows.filter((t) =>
          [t.title, t.artist, t.album, t.filename, ...(t.genres ?? [])].some(
            (v) => v.toLocaleLowerCase().includes(term),
          ),
        )
      : rows;
  }, [
    data,
    library,
    sec,
    name,
    list,
    query,
    sort,
    descending,
    historySet,
    separators,
  ]);
  const collections = useMemo(() => {
    const map = new Map<string, Track[]>();
    for (const t of library) {
      for (const label of labels(t, sec, separators)) {
        if (!map.has(label)) map.set(label, []);
        map.get(label)!.push(t);
      }
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b));
  }, [library, sec, separators]);
  const page = list?.name ?? (name ? titleOf(sec, name) : sec);
  async function makeList(queue: boolean) {
    const trimmed = input.trim();
    if (!trimmed) return;
    await run(async () => {
      const before = new Set(data?.playlists.map((x) => x.id));
      let next = await window.music.edit("create-playlist", trimmed);
      const id = next.playlists.find((x) => !before.has(x.id))?.id;
      if (queue && id)
        for (const trackId of new Set(p.queue.entries.map((e) => e.id)))
          next = await window.music.edit("playlist-track", id, trackId);
      if (id) navigate("Playlists", id);
      return next;
    });
    setModal(null);
  }
  function refreshArtwork() {
    const next = Date.now();
    setVersion(next);
    save("artVersion", next);
  }
  function addArt(key: string) {
    void attempt(async () => {
      if (await window.music.pickArt(key)) {
        refreshArtwork();
      }
    });
  }
  function showTracks(rows: Track[], source = page) {
    return (
      <div className="track-list">
        {rows.slice(0, limit).map((t, i) => (
          <div
            className={"track-row " + (t.id === p.track?.id ? "current" : "")}
            key={t.id}
            onContextMenu={(e) => {
              e.preventDefault();
              menu(t);
            }}
          >
            {selection && (
              <input
                type="checkbox"
                aria-label={"Select " + t.title}
                checked={selection.has(t.id)}
                onChange={() => toggleSelected(t.id)}
              />
            )}
            <button
              className="track-main"
              onClick={(e) => {
                if (selection || e.ctrlKey || e.metaKey) {
                  toggleSelected(t.id);
                  return;
                }
                if (sec === "Trash" || sec === "Hidden tracks") menu(t);
                else if (p.track?.id === t.id) p.toggle();
                else p.start(rows, t.id, false, source);
              }}
              disabled={
                !t.available && sec !== "Trash" && sec !== "Hidden tracks"
              }
              aria-label={"Play " + t.title}
            >
              <Cover track={t} version={version} />
              <span className="track-copy">
                <strong>{t.title}</strong>
                <small>
                  {t.artist || "Unknown artist"}
                  {t.album ? " · " + t.album : ""}
                </small>
              </span>
            </button>
            {!t.available && (
              <small className="muted">{tr("Unavailable")}</small>
            )}
            {list && !query && (
              <IconButton
                icon="arrow-up-narrow-wide"
                label="Move up in playlist"
                disabled={i === 0}
                onClick={() => {
                  const ids = [...list.tracks],
                    n = ids.indexOf(t.id);
                  [ids[n - 1], ids[n]] = [ids[n], ids[n - 1]];
                  void edit("playlist-order", list.id, ids);
                }}
              />
            )}
            {t.priority && (
              <span
                className={"priority priority-" + t.priority}
                title={t.priority + " priority"}
              />
            )}
            <small className="track-time">
              {t.duration ? clock(t.duration) : ""}
            </small>
            {sec === "Trash" ? (
              <button
                className="chip"
                onClick={() => void edit("restore", t.id)}
              >
                {tr("Restore")}
              </button>
            ) : sec === "Hidden tracks" ? (
              <button
                className="chip"
                onClick={() => void edit("hide", t.id, false)}
              >
                {tr("Unhide")}
              </button>
            ) : (
              <IconButton
                icon={t.favourite ? "favorite-filled" : "favorite"}
                active={t.favourite}
                label={"Favourite " + t.title}
                onClick={() => void edit("favourite", t.id, !t.favourite)}
              />
            )}
            <IconButton
              icon="more-vert"
              label={"Actions for " + t.title}
              onClick={() => menu(t)}
            />
          </div>
        ))}
        {rows.length > limit && (
          <button className="chip" onClick={() => setLimit(limit + 150)}>
            {tr("Show more tracks")}
          </button>
        )}
      </div>
    );
  }
  function card(
    label: string,
    rows: Track[],
    click: () => void,
    group?: string,
  ) {
    return (
      <button className="tile" key={group ?? label} onClick={click}>
        <div
          className={"tile-art " + (rows.length >= 4 && !group ? "mosaic" : "")}
        >
          {(rows.length >= 4 && !group ? rows.slice(0, 4) : [rows[0]]).map(
            (t, i) => (
              <Cover key={i} track={t} version={version} group={group} />
            ),
          )}
        </div>
        <strong>{label}</strong>
        <small>
          {rows.length} {rows.length === 1 ? "track" : "tracks"}
        </small>
      </button>
    );
  }
  const linked = (tab: string) =>
    tabs.find(([n]) => n === tab)?.[1] ?? "library-music";
  const openSheet = (m: Modal) => {
    setListModalReturn(false);
    setInput("");
    setModal(m);
  };
  const selectedBackground = resolveBackground(
    appearance.design === "Vinyl" ? appearance.vinylBackground : null,
    appearance.atmosphere,
  );
  const trackPage =
    sec === "Tracks" ||
    sec === "Search" ||
    sec === "Favourites" ||
    sec === "Trash" ||
    sec === "Hidden tracks" ||
    sec === "Recently played" ||
    !!name;
  const showNotice = notice || p.message;
  return (
    <div
      className={"shell " + (compact ? "compact" : "")}
      data-small-rail={sidebar.smallRail}
      data-expanded={sidebar.expanded}
      data-drawer={sidebar.overlay && !compact}
    >
      <TitleBar compact={compact} sidebar={sidebar} search={openSearch} />
      {!compact && (
        <>
          <Sidebar sidebar={sidebar} section={sec} navigate={navigate} />
          {sec !== "Spotify" && <main
            inert={sidebar.overlay}
            key={sec + String(name)}
            className={sec === "Now playing" ? "playback-main" : ""}
          >
            {sec !== "Now playing" && (
              <header className="page-title">
                <div>
                  {(name ||
                    [
                      "Upcoming",
                      "Hidden tracks",
                      "Recently played",
                      "Trash",
                    ].includes(sec)) && (
                    <IconButton icon="arrow-back" label="Back" onClick={back} />
                  )}
                  <h1>{name ? page : tr(page)}</h1>
                </div>
                <div className="buttons">
                  {sec === "Home" || sec === "Tracks" ? (
                    <IconButton
                      icon="create-new-folder"
                      label="Add music folder"
                      onClick={() => void run(window.music.addFolder)}
                    />
                  ) : null}
                </div>
              </header>
            )}
            {sec === "Now playing" ? (
              <NowPlaying
                p={p}
                appearance={appearance}
                palette={sleeve}
                version={version}
                onBack={back}
                onQueue={() => navigate("Upcoming")}
                onMenu={menu}
                onFav={(t) => void edit("favourite", t.id, !t.favourite)}
                onEffects={() => openSheet("effects")}
                onAppearance={() => openSheet("appearance")}
                onBackgrounds={() => openSheet("backgrounds")}
                openSleep={() => openSheet("sleep")}
                onArtist={(n) => navigate("Artists", n || "Unknown artist")}
                onAlbum={(n) => navigate("Albums", n)}
              />

            ) : sec === "Library Sync" ? (
              <SyncView
                data={data}
                run={run}
                busy={busy}
                setNotice={setNotice}
              />
            ) : sec === "Home" ? (
              <>
                {!library.length ? (
                  <div className="welcome">
                    <div>
                      <h2>{tr("Your music starts here")}</h2>
                      <p>
                        Add a music folder or sync the tracks on your phone.
                      </p>
                      <div className="buttons">
                        <button
                          className="primary"
                          onClick={() => void run(window.music.addFolder)}
                        >
                          <Icon name="folder" />
                          {tr("Add music folder")}
                        </button>
                        <button
                          className="secondary"
                          onClick={() => navigate("Library Sync")}
                        >
                          {tr("Library Sync")}
                        </button>
                      </div>
                    </div>
                    <Disc />
                  </div>
                ) : (
                  <>
                    <div className="section-title">
                      <h2>{tr("Favourites")}</h2>
                      <IconButton
                        icon="east"
                        label="See favourites"
                        onClick={() => navigate("Favourites")}
                      />
                    </div>
                    <div className="tiles home-tiles">
                      {card(
                        "Favourite tracks",
                        library.filter((t) => t.favourite),
                        () => navigate("Favourites"),
                      )}
                      {data?.artists.slice(0, 5).map((artist) => {
                        const rows = library.filter((t) =>
                          artistNames(t).some((a) => artistKey(a) === artist),
                        );
                        return rows.length
                          ? card(
                              rows[0].artist,
                              rows,
                              () => navigate("Artists", rows[0].artist),
                              "Artists:" + rows[0].artist,
                            )
                          : null;
                      })}
                      {favouriteGroups.map((key) => {
                        const split = key.indexOf(":"),
                          section = key.slice(0, split),
                          name = key.slice(split + 1);
                        const l =
                          section === "Playlists"
                            ? data?.playlists.find((x) => x.id === name)
                            : undefined;
                        const rows = l
                          ? library.filter((t) => l.tracks.includes(t.id))
                          : library.filter((t) =>
                              labels(t, section, separators).includes(name),
                            );
                        if (!l && !rows.length) return null;
                        return card(
                          l?.name ?? name,
                          rows,
                          () => navigate(section, name),
                          key,
                        );
                      })}
                    </div>
                    <div className="section-title">
                      <h2>{tr("Albums")}</h2>
                      <IconButton
                        icon="east"
                        label="See albums"
                        onClick={() => navigate("Albums")}
                      />
                    </div>
                    <div className="tiles home-tiles">
                      {[
                        ...new Set(
                          library.filter((t) => t.album).map((t) => t.album),
                        ),
                      ]
                        .slice(0, 6)
                        .map((album) =>
                          card(
                            album,
                            library.filter((t) => t.album === album),
                            () => navigate("Albums", album),
                            "Albums:" + album,
                          ),
                        )}
                    </div>
                    <div className="section-title">
                      <h2>
                        {historySet.length
                          ? "Recently played"
                          : "Recently added"}
                      </h2>
                      <IconButton
                        icon="east"
                        label="See tracks"
                        onClick={() =>
                          navigate(
                            historySet.length ? "Recently played" : "Tracks",
                          )
                        }
                      />
                    </div>
                    {showTracks(
                      historySet.length
                        ? historySet
                            .map((id) => p.tracks.get(id))
                            .filter(
                              (t): t is Track => !!t && !t.hidden && !t.trash,
                            )
                            .slice(0, 10)
                        : [...library]
                            .sort((a, b) => b.modified - a.modified)
                            .slice(0, 10),
                      "Home",
                    )}
                  </>
                )}
                <div className="section-title">
                  <h2>{tr("Library")}</h2>
                </div>
                <div className="shortcuts">
                  {tabs.slice(1, 7).map(([tab, icon]) => (
                    <button key={tab} onClick={() => navigate(tab)}>
                      <Icon name={icon} />
                      {tr(tab)}
                      <Icon name="keyboard-arrow-right" size={18} />
                    </button>
                  ))}
                </div>
              </>
            ) : sec === "Upcoming" ? (
              <>
                <div className="toolbar">
                  <span>
                    {p.queue.entries.length} {tr("tracks")}
                  </span>
                  <button
                    className="chip"
                    disabled={!p.track}
                    onClick={() => openSheet("save-queue")}
                  >
                    {tr("Save as playlist")}
                  </button>
                  <button
                    className="chip"
                    disabled={!p.track}
                    onClick={() => openSheet("clear-queue")}
                  >
                    {tr("Clear queue")}
                  </button>
                </div>
                {p.queue.entries.map((entry, i) => {
                  const t = p.tracks.get(entry.id);
                  if (!t) return null;
                  return (
                    <div
                      className={
                        "track-row " + (i === p.index ? "current" : "")
                      }
                      key={entry.key}
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", entry.key)
                      }
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        p.move(
                          p.queue.entries.findIndex(
                            (x) =>
                              x.key === e.dataTransfer.getData("text/plain"),
                          ),
                          i,
                        );
                      }}
                    >
                      <button
                        className="track-main"
                        onClick={() => p.select(i)}
                      >
                        <Cover track={t} version={version} />
                        <span className="track-copy">
                          <strong>{t.title}</strong>
                          <small>
                            {i === p.index
                              ? "Now playing"
                              : t.artist || "Unknown artist"}
                          </small>
                        </span>
                      </button>
                      <IconButton
                        icon="arrow-up-narrow-wide"
                        label="Move up"
                        disabled={!i}
                        onClick={() => p.move(i, i - 1)}
                      />
                      <IconButton
                        icon="arrow-down-wide-narrow"
                        label="Move down"
                        disabled={i === p.queue.entries.length - 1}
                        onClick={() => p.move(i, i + 1)}
                      />
                      <IconButton
                        icon="close"
                        label="Remove from queue"
                        onClick={() => p.remove(i)}
                      />
                    </div>
                  );
                })}
                {!p.track && (
                  <div className="empty">
                    <Icon name="queue-music" size={54} />
                    <h2>{tr("Your queue is empty")}</h2>
                  </div>
                )}
              </>
            ) : sec === "Settings" ? (
              <div className="settings-list">
                <Action
                  icon="format-paint"
                  onClick={() => openSheet("appearance")}
                >
                  Appearance
                </Action>
                <Action icon="graphic-eq" onClick={() => openSheet("effects")}>
                  Audio effects
                </Action>
                <Action icon="timer" onClick={() => openSheet("sleep")}>
                  Sleep timer
                </Action>
                <Action
                  icon="swap-vert"
                  onClick={() => navigate("Library Sync")}
                >
                  Library Sync
                </Action>
                <h2>{tr("Playback")}</h2>
                <label className="setting">
                  {tr("Priority shuffle")}
                  <input
                    type="checkbox"
                    checked={p.priority}
                    onChange={(e) => {
                      p.priority = e.target.checked;
                      save("priorityShuffle", p.priority);
                      p.emit();
                    }}
                  />
                </label>
                {(
                  [
                    ["smooth", "Preload the next track"],
                    ["aware", "Queue-aware Play Next"],
                    ["keepRepeat", "Keep repeat one when skipping"],
                    ["reshuffle", "Reshuffle on launch"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="setting">
                    {tr(label)}
                    <input
                      type="checkbox"
                      checked={p[k]}
                      onChange={(e) => {
                        p[k] = e.target.checked;
                        save(k, p[k]);
                        if (k === "aware") p.queue.nextKeys = [];
                        p.emit();
                      }}
                    />
                  </label>
                ))}
                <label className="setting">
                  {tr("Restore last position")}
                  <input
                    type="checkbox"
                    checked={p.restore}
                    onChange={(e) => {
                      p.restore = e.target.checked;
                      save("restore", p.restore);
                      p.emit();
                    }}
                  />
                </label>
                <label className="setting">
                  {tr("Open on startup")}
                  <select
                    defaultValue={stored("openTab", "Home")}
                    onChange={(e) => save("openTab", e.target.value)}
                  >
                    {tabs.map(([t]) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label className="setting">
                  Continue in system tray when closed
                  <input
                    type="checkbox"
                    checked={background}
                    onChange={(e) =>
                      void attempt(async () =>
                        setBackground(
                          await window.music.background(e.target.checked),
                        ),
                      )
                    }
                  />
                </label>
                <Action
                  icon="fullscreen"
                  onClick={() => void window.music.window("fullscreen")}
                >
                  Toggle full screen
                </Action>
                <Action icon="lyrics" onClick={() => openSheet("provider")}>
                  Lyrics provider
                </Action>
                <Action
                  icon="widget-width"
                  onClick={() =>
                    void window.music.window("compact").then(setCompact)
                  }
                >
                  Compact player
                </Action>
                <h2>{tr("Library")}</h2>
                <Action
                  icon="sort"
                  onClick={() => {
                    setDraftFilters(filters);
                    openSheet("filters");
                  }}
                >
                  Library filters
                </Action>
                <Action icon="translate" onClick={() => openSheet("language")}>
                  Language
                </Action>
                <Action
                  icon="create-new-folder"
                  onClick={() => void run(window.music.addFolder)}
                >
                  Add music folder
                </Action>
                <Action
                  icon="cached"
                  onClick={() =>
                    void run(async () => {
                      const view = await window.music.scan();
                      refreshArtwork();
                      return view;
                    })
                  }
                >
                  Rescan folders
                </Action>
                <Action
                  icon="visibility-off-filled"
                  onClick={() => navigate("Hidden tracks")}
                >
                  Hidden tracks
                </Action>
                <Action icon="delete" onClick={() => navigate("Trash")}>
                  Trash
                </Action>
                <Action icon="save" onClick={() => openSheet("backup")}>
                  Backup and restore
                </Action>
              </div>
            ) : sec === "Insights" ? (
              <>
                <div className="buttons">
                  <select
                    aria-label="Listening period"
                    value={recapDays}
                    onChange={(e) => setRecapDays(+e.target.value)}
                  >
                    {[7, 30, 90, 365].map((d) => (
                      <option value={d} key={d}>
                        {d} days
                      </option>
                    ))}
                  </select>
                  <button
                    className="chip"
                    onClick={() => navigate("Recently played")}
                  >
                    {tr("Recently played")}
                  </button>
                </div>
                <Insights
                  version={version}
                  p={p}
                  days={recapDays}
                  play={(t) => p.start([t])}
                />
              </>
            ) : groups.includes(sec) && !name ? (
              <>
                <input
                  className="filter"
                  aria-label={"Search " + sec}
                  placeholder={"Search " + sec.toLowerCase()}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="tiles">
                  {collections
                    .filter(([label]) =>
                      label.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map(([label, rows]) =>
                      card(
                        titleOf(sec, label),
                        rows,
                        () => navigate(sec, label),
                        sec + ":" + label,
                      ),
                    )}
                </div>
                {!collections.length && (
                  <Empty onAdd={() => void run(window.music.addFolder)} />
                )}
              </>
            ) : sec === "Playlists" && !name ? (
              <>
                <div className="toolbar">
                  <button
                    className="primary"
                    onClick={() => openSheet("create")}
                  >
                    <Icon name="add" />
                    {tr("New playlist")}
                  </button>
                  <button
                    className="chip"
                    onClick={() =>
                      void attempt(async () => {
                        const result = await window.music.importList();
                        await refresh();
                        if (result) {
                          navigate("Playlists", result.id);
                          if (result.missing)
                            setNotice(
                              result.missing + " tracks could not be matched.",
                            );
                        }
                      })
                    }
                  >
                    Import M3U
                  </button>
                </div>
                <div className="tiles">
                  {data?.playlists.map((l) =>
                    card(
                      l.name,
                      l.tracks.flatMap((id) => p.tracks.get(id) ?? []),
                      () => navigate("Playlists", l.id),
                      "Playlists:" + l.id,
                    ),
                  )}
                </div>
              </>
            ) : trackPage ? (
              <>
                {selection && (
                  <div className="selection-bar">
                    <strong>{selection.size} selected</strong>
                    <button
                      onClick={() =>
                        setSelection(new Set(visible.map((t) => t.id)))
                      }
                    >
                      Select all
                    </button>
                    <button
                      disabled={!selection.size}
                      onClick={() => {
                        p.enqueue(
                          visible.filter((t) => selection.has(t.id)),
                          true,
                        );
                        setSelection(null);
                      }}
                    >
                      Play next
                    </button>
                    <button
                      disabled={!selection.size}
                      onClick={() => {
                        p.enqueue(
                          visible.filter((t) => selection.has(t.id)),
                          false,
                        );
                        setSelection(null);
                      }}
                    >
                      Add to queue
                    </button>
                    <button
                      disabled={!selection.size}
                      onClick={() =>
                        bulk(
                          "favourite",
                          !visible
                            .filter((t) => selection.has(t.id))
                            .every((t) => t.favourite),
                        )
                      }
                    >
                      {visible
                        .filter((t) => selection.has(t.id))
                        .every((t) => t.favourite) && selection.size
                        ? "Unfavourite"
                        : "Favourite"}
                    </button>
                    <button
                      disabled={!selection.size}
                      onClick={() => openSheet("bulk-playlist")}
                    >
                      Add to playlist
                    </button>
                    {list && (
                      <button
                        disabled={!selection.size}
                        onClick={() => bulk("playlist", false, list.id)}
                      >
                        Remove from playlist
                      </button>
                    )}
                    <button
                      disabled={!selection.size}
                      onClick={() => bulk("hide")}
                    >
                      Hide selected
                    </button>
                    <IconButton
                      icon="close"
                      label="Cancel selection"
                      onClick={() => setSelection(null)}
                    />
                  </div>
                )}
                <div className="toolbar">
                  {!["Trash", "Hidden tracks"].includes(sec) && (
                    <>
                      <button
                        className="primary"
                        disabled={!visible.some((t) => t.available)}
                        onClick={() => p.start(visible, undefined, false, page)}
                      >
                        <Icon name="play-arrow-filled" />
                        {tr("Play")}
                      </button>
                      <button
                        className="chip"
                        disabled={!visible.some((t) => t.available)}
                        onClick={() => p.start(visible, undefined, true, page)}
                      >
                        <Icon name="shuffle" />
                        {tr("Shuffle")}
                      </button>
                    </>
                  )}
                  {name && (sec === "Albums" || sec === "Playlists") && (
                    <IconButton
                      icon={
                        favouriteGroups.includes(sec + ":" + name)
                          ? "favorite-filled"
                          : "favorite"
                      }
                      label="Favourite collection"
                      active={favouriteGroups.includes(sec + ":" + name)}
                      onClick={() => {
                        const k = sec + ":" + name;
                        const next = favouriteGroups.includes(k)
                          ? favouriteGroups.filter((v) => v !== k)
                          : [...favouriteGroups, k];
                        setFavouriteGroups(next);
                        save("favouriteGroups", next);
                      }}
                    />
                  )}
                  {name && (
                    <IconButton
                      icon="image"
                      label="Change artwork"
                      onClick={() => addArt(sec + ":" + name)}
                    />
                  )}
                  {list && (
                    <>
                      <IconButton
                        icon="edit"
                        label="Rename playlist"
                        onClick={() => {
                          setInput(list.name);
                          setModal("rename");
                        }}
                      />
                      <IconButton
                        icon="download"
                        label="Export M3U"
                        onClick={() =>
                          void attempt(() =>
                            window.music.exportList(list.name, list.tracks),
                          )
                        }
                      />
                      <IconButton
                        icon="delete"
                        label="Delete playlist"
                        onClick={() => openSheet("list-delete")}
                      />
                    </>
                  )}
                  {sec === "Artists" && name && (
                    <IconButton
                      icon={
                        data?.artists.includes(artistKey(name))
                          ? "favorite-filled"
                          : "favorite"
                      }
                      label="Favourite artist"
                      onClick={() =>
                        void edit(
                          "artist",
                          name,
                          !data?.artists.includes(artistKey(name)),
                        )
                      }
                    />
                  )}
                  {!selection && !["Trash", "Hidden tracks"].includes(sec) && (
                    <IconButton
                      icon="check-circle"
                      label="Select tracks"
                      onClick={() => setSelection(new Set())}
                    />
                  )}
                  <span className="spacer" />
                  {!list && (
                    <>
                      <select
                        aria-label="Sort tracks"
                        value={sort}
                        onChange={(e) => {
                          setSort(e.target.value);
                          save("sort", e.target.value);
                        }}
                      >
                        {[
                          "Title",
                          "Artist",
                          "Album",
                          "Duration",
                          "Track number",
                          "Modified",
                        ].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <IconButton
                        icon={
                          descending
                            ? "arrow-down-wide-narrow"
                            : "arrow-up-narrow-wide"
                        }
                        label="Reverse sort"
                        onClick={() => {
                          save("descending", !descending);
                          setDescending(!descending);
                        }}
                      />
                    </>
                  )}
                </div>
                <input
                  className="filter"
                  type="search"
                  ref={searchBox}
                  autoFocus={sec === "Search"}
                  placeholder="Search tracks, artists or albums"
                  aria-label="Search tracks"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setLimit(150);
                  }}
                />
                {visible.length ? (
                  showTracks(visible)
                ) : (
                  <div className="empty">
                    <Icon name={query ? "search-off" : linked(sec)} size={46} />
                    <h2>
                      {query
                        ? "No matching tracks"
                        : sec === "Trash"
                          ? "Trash is empty"
                          : "No tracks here yet"}
                    </h2>
                    {sec === "Tracks" && !query && (
                      <button
                        className="chip"
                        onClick={() => void run(window.music.addFolder)}
                      >
                        {tr("Add music folder")}
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </main>}
        </>
      )}
      {(openedSpotify || sec === "Spotify") && <main
        hidden={compact || sec !== "Spotify"} inert={compact || sec !== "Spotify" || sidebar.overlay}
        aria-label="Spotify">
        <header className="page-title"><h1>Spotify</h1></header>
        <SpotifyPage transport={spotify} local={p} visible={!compact && sec === "Spotify"} />
      </main>}
      {spotify.session?.authenticated && (sec === "Spotify" || (spotify.engaged && !p.playing)) ? (
        <SpotifyControls t={spotify} compact={compact} open={() => {
          if (compact) void window.music.window("compact").then(setCompact);
          navigate("Spotify");
        }} />
      ) : (sec !== "Now playing" || compact) && (
        <footer className="mini" inert={!compact && sidebar.overlay}>
          <button
            className="mini-track"
            aria-label="Open Now Playing"
            disabled={!p.track}
            onClick={() => {
              if (compact) {
                void window.music.window("compact").then(setCompact);
              }
              navigate("Now playing");
            }}
          >
            <span className="cover"><FadingArtwork src={p.track ? coverURL(p.track.hash, version) : "/music-glyph.png"} /></span>
            <span>
              <strong>{p.track?.title ?? "Nothing queued"}</strong>
              <small>{p.track?.artist || "Nothing Music"}</small>
            </span>
          </button>
          <div className="mini-controls">
            <IconButton
              icon="skip-previous-filled"
              label="Previous track"
              onClick={() => p.next(-1)}
              disabled={!p.track}
            />
            <IconButton
              icon={p.playing ? "pause-filled" : "play-arrow-filled"}
              label={p.playing ? "Pause" : "Play"}
              cls="mini-play"
              onClick={() => p.toggle()}
              disabled={!p.track}
            />
            <IconButton
              icon="skip-next-filled"
              label="Next track"
              onClick={() => p.next(1)}
              disabled={!p.track}
            />
          </div>
          <div className="mini-seek">
            <span>{clock(p.time)}</span>
            <input
              aria-label="Playback position"
              type="range"
              min="0"
              max={p.duration || 1}
              step=".1"
              value={p.time}
              onChange={(e) => p.seek(+e.target.value)}
            />
            <span>{clock(p.duration)}</span>
          </div>
          <div className="mini-volume">
            <Icon name="volume-up-filled" size={18} />
            <input
              aria-label="Volume"
              type="range"
              min="0"
              max="1"
              step=".01"
              value={p.volume}
              onChange={(e) => p.setVolume(+e.target.value)}
            />
          </div>
          <IconButton
            icon={compact ? "fullscreen-exit" : "view-agenda"}
            label={compact ? "Expand player" : "Upcoming"}
            onClick={() =>
              compact
                ? void window.music.window("compact").then(setCompact)
                : navigate("Upcoming")
            }
          />
        </footer>
      )}
      {showNotice && (
        <div role="alert" className="toast">
          {showNotice}
          <IconButton
            icon="close"
            label="Dismiss message"
            onClick={() => {
              setNotice("");
              p.message = "";
              p.emit();
            }}
          />
        </div>
      )}
      {modal && (
        <Sheet
          title={
            modal === "menu"
              ? track?.title || "Track actions"
              : ({
                  "bulk-playlist": "Add to playlist",
                  filters: "Library filters",
                  language: "Language",
                  provider: "Lyrics provider",
                  effects: "Audio effects",
                  appearance: "Appearance",
                  backgrounds: "Playback background",
                  sleep: "Sleep timer",
                  metadata: "Edit track metadata",
                  details: "Track details",
                  membership: "Add to playlist",
                  create: "New playlist",
                  rename: "Rename playlist",
                  delete: "Delete everywhere?",
                  "list-delete": "Delete playlist?",
                  "save-queue": "Save queue as playlist",
                  "clear-queue": "Clear queue?",
                  backup: "Backup and restore",
                  restore: "Restore backup?",
                  recap: "Listening recap",
                }[modal] ?? "")
          }
          close={() => setModal(null)}
        >
          {modal === "bulk-playlist" && selection && (
            <>
              {data?.playlists.map((l) => (
                <Action
                  key={l.id}
                  icon="playlist-add"
                  onClick={() => bulk("playlist", true, l.id)}
                >
                  {l.name}
                </Action>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!input.trim()) return;
                  const ids = [...selection];
                  void run(async () => {
                    const old = new Set(data?.playlists.map((l) => l.id));
                    const v = await window.music.edit("create-playlist", input);
                    const l = v.playlists.find((l) => !old.has(l.id));
                    return l
                      ? window.music.edit("bulk", "playlist", {
                          value: true,
                          playlist: l.id,
                          ids,
                        })
                      : v;
                  });
                  setSelection(null);
                  setModal(null);
                }}
              >
                <label>
                  New playlist
                  <input
                    required
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                </label>
                <button className="primary">Create and add</button>
              </form>
            </>
          )}
          {modal === "filters" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save("viewFilters", draftFilters);
                setFilters(draftFilters);
                setModal(null);
              }}
            >
              <label>
                Minimum track duration (seconds)
                <input
                  type="number"
                  min="0"
                  max="3600"
                  value={draftFilters.seconds}
                  onChange={(e) =>
                    setDraftFilters({
                      ...draftFilters,
                      seconds: Math.max(0, Number(e.target.value)),
                    })
                  }
                />
              </label>
              <label>
                Excluded folder paths (one per line)
                <textarea
                  rows={3}
                  value={draftFilters.blocked}
                  onChange={(e) =>
                    setDraftFilters({
                      ...draftFilters,
                      blocked: e.target.value,
                    })
                  }
                />
              </label>
              <label>
                Additional artist separators (comma separated)
                <input
                  value={draftFilters.separators}
                  onChange={(e) =>
                    setDraftFilters({
                      ...draftFilters,
                      separators: e.target.value,
                    })
                  }
                />
              </label>
              <button className="primary">{tr("Save filters")}</button>
            </form>
          )}
          {modal === "language" && (
            <label className="setting">
              {tr("Language")}
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                <option value="system">{tr("System")}</option>
                {languageNames.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {modal === "provider" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  if (new URL(provider.endpoint).protocol !== "https:")
                    throw Error("Use an HTTPS endpoint.");
                  save("lyricProvider", provider);
                  setModal(null);
                } catch (e) {
                  setNotice(String(e));
                }
              }}
            >
              <label>
                {tr("Name")}
                <input
                  value={provider.name}
                  required
                  onChange={(e) =>
                    setProvider({ ...provider, name: e.target.value })
                  }
                />
              </label>
              <label>
                {tr("HTTPS endpoint")}
                <input
                  value={provider.endpoint}
                  required
                  onChange={(e) =>
                    setProvider({ ...provider, endpoint: e.target.value })
                  }
                />
              </label>
              <small>
                Use %name%, %artistName%, %albumName% or %duration% in the URL.
                Lookup sends the chosen track’s details to this provider.
              </small>
              <label>
                JSON field path (blank for plain text)
                <input
                  value={provider.field}
                  onChange={(e) =>
                    setProvider({ ...provider, field: e.target.value })
                  }
                />
              </label>
              <label>
                {tr("Request headers")}
                <textarea
                  value={provider.headers}
                  onChange={(e) =>
                    setProvider({ ...provider, headers: e.target.value })
                  }
                />
              </label>
              <div className="buttons">
                <button className="primary" type="submit">
                  {tr("Save provider")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    save("lyricProvider", null);
                    setProvider({
                      name: "",
                      endpoint: "",
                      field: "",
                      headers: "",
                    });
                    setModal(null);
                  }}
                >
                  {tr("Remove provider")}
                </button>
              </div>
            </form>
          )}
          {modal === "effects" && <Equalizer p={p} />}
          {modal === "appearance" && (
            <>
              <label className="setting">
                {tr("Theme")}
                <select
                  value={appearance.theme}
                  onChange={(e) => appearanceUpdate({ theme: e.target.value })}
                >
                  {["system", "light", "dark"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="setting">
                {tr("Accent colour")}
                <input
                  type="color"
                  value={appearance.accent}
                  onChange={(e) => appearanceUpdate({ accent: e.target.value })}
                />
              </label>
              <ThemeFiles
                appearance={appearance}
                update={appearanceUpdate}
                report={setNotice}
              />
              <label className="setting">
                Body font
                <select
                  value={appearance.bodyFont}
                  onChange={(e) =>
                    appearanceUpdate({ bodyFont: e.target.value })
                  }
                >
                  {[
                    "Geist",
                    "Geist Mono",
                    "NType",
                    "NDot",
                    "System",
                    ...(appearance.font === "Custom" ||
                    appearance.bodyFont === "Custom"
                      ? ["Custom"]
                      : []),
                  ].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="setting">
                {tr("Heading font")}
                <select
                  value={appearance.font}
                  onChange={(e) => appearanceUpdate({ font: e.target.value })}
                >
                  {[
                    "NType",
                    "NDot",
                    "Geist",
                    "Geist Mono",
                    "System",
                    ...(appearance.font === "Custom" ? ["Custom"] : []),
                  ].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <Action
                icon="upload"
                onClick={() =>
                  void attempt(async () => {
                    if (await window.music.pickFont()) {
                      const font = new FontFace(
                        "UserFont",
                        'url("/custom-font?v=' + Date.now() + '")',
                      );
                      await font.load();
                      document.fonts.add(font);
                      appearanceUpdate({ font: "Custom" });
                    }
                  })
                }
              >
                Import custom font
              </Action>
              {(["background", "panel"] as const).map((k) => (
                <label key={k} className="setting">
                  {k === "background" ? "Background colour" : "Panel colour"}
                  <input
                    type="color"
                    value={
                      appearance[k] ||
                      (k === "background" ? "#000000" : "#1c1c1c")
                    }
                    onChange={(e) => appearanceUpdate({ [k]: e.target.value })}
                  />
                </label>
              ))}
              <button
                className="chip"
                onClick={() =>
                  appearanceUpdate({
                    background: "",
                    panel: "",
                    palette: "",
                    accent: defaultAppearance.accent,
                  })
                }
              >
                {tr("Reset colours")}
              </button>
              <label className="setting">
                {tr("Now Playing artwork")}
                <select
                  value={appearance.design}
                  onChange={(e) => appearanceUpdate({ design: e.target.value })}
                >
                  {["Vinyl", "Vinyl legacy", "Plain", "Immersive"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <div className="setting control-placement">
                <span id="control-placement-title">{tr("Now Playing controls")}</span>
                <div role="radiogroup" aria-labelledby="control-placement-title">
                  {(["right", "bottom"] as const).map((position) => (
                    <label key={position}>
                      <input type="radio" name="now-playing-controls" value={position}
                        checked={(appearance.controlsAtBottom === true) === (position === "bottom")}
                        onChange={() => appearanceUpdate({ controlsAtBottom: position === "bottom" })} />
                      <svg viewBox="0 0 22 18" width="21" height="17" fill="none"
                        stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
                        <rect x="1.5" y="1.5" width="19" height="15" rx="3.5" />
                        {position === "bottom" ? <>
                          <circle cx="11" cy="6.7" r="2.5" />
                          <path d="M5 12.7h12" strokeLinecap="round" strokeWidth="2" />
                        </> : <>
                          <circle cx="7.6" cy="9" r="3.5" />
                          <path d="M15 5.7v6.6" strokeLinecap="round" strokeWidth="2" />
                        </>}
                      </svg>
                      {tr(position === "right" ? "Right" : "Bottom")}
                    </label>
                  ))}
                </div>
              </div>
              <button className="setting vinyl-setting" onClick={() => openSheet("backgrounds")}>
                <Icon name="mist" />
                {tr("Playback background")}
                <span>{tr(VINYL_BACKGROUNDS.find(({ id }) => id === selectedBackground)!.label)}</span>
                <Icon name="keyboard-arrow-right" size={18} />
              </button>
              {(
                [
                  ["fast", "Standard vinyl speed · 33⅓ RPM"],
                  ["wave", "Waveform seekbar"],
                  ["center", "Centred track information"],
                  ["tapArt", "Tap artwork to play or pause"],
                  ["square", "Square library artwork"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="setting">
                  {label}
                  <input
                    type="checkbox"
                    checked={appearance[key]}
                    onChange={(e) =>
                      appearanceUpdate({ [key]: e.target.checked })
                    }
                  />
                </label>
              ))}
            </>
          )}
          {modal === "backgrounds" && (
            <BackgroundPicker
              artwork={p.track ? coverURL(p.track.hash, version) + "&record=1" : undefined}
              vinyl={appearance.design === "Vinyl"}
              value={selectedBackground}
              onSelect={(mode) => {
                appearanceUpdate(appearance.design === "Vinyl"
                  ? { vinylBackground: mode }
                  : { atmosphere: mode === "atmosphere" });
                setModal(null);
              }}
            />
          )}
          {modal === "sleep" && (
            <>
              <label className="setting">
                Finish the current track when the timer expires
                <input
                  type="checkbox"
                  checked={p.finishTrack}
                  onChange={(e) => {
                    p.finishTrack = e.target.checked;
                    save("finishTrack", p.finishTrack);
                    p.emit();
                  }}
                />
              </label>
              <p className="muted">
                {p.sleep === "track"
                  ? "Playback stops at the end of this track."
                  : typeof p.sleep === "number"
                    ? "Playback stops at " +
                      new Date(p.sleep).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Choose when playback should stop."}
              </p>
              <div className="buttons">
                {[5, 15, 30, 45, 60].map((m) => (
                  <button
                    className="chip"
                    key={m}
                    onClick={() => {
                      p.setSleep(Date.now() + m * 60000);
                      setModal(null);
                    }}
                  >
                    {m}
                    {tr("min")}
                  </button>
                ))}
              </div>
              <form
                className="buttons"
                onSubmit={(e) => {
                  e.preventDefault();
                  const m = Number(input);
                  if (m > 0 && m <= 1440) {
                    p.setSleep(Date.now() + m * 60000);
                    setModal(null);
                  }
                }}
              >
                <input
                  type="number"
                  min="1"
                  max="1440"
                  required
                  placeholder="Minutes"
                  aria-label="Custom timer minutes"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
                <button type="submit">{tr("Set timer")}</button>
              </form>
              <Action
                icon="music-note"
                disabled={!p.track}
                onClick={() => {
                  p.setSleep("track");
                  setModal(null);
                }}
              >
                End of current track
              </Action>
              {p.sleep && (
                <Action
                  icon="close"
                  onClick={() => {
                    p.setSleep(null);
                    setModal(null);
                  }}
                >
                  Cancel timer
                </Action>
              )}
            </>
          )}
          {modal === "menu" && track && (
            <>
              <div className="menu-track">
                <Cover track={track} version={version} />
                <div>
                  {track.artist || "Unknown artist"}
                  <small>{track.album}</small>
                </div>
              </div>
              {track.trash ? (
                <>
                  <Action
                    icon="history"
                    onClick={() => {
                      void edit("restore", track.id);
                      setModal(null);
                    }}
                  >
                    Restore track
                  </Action>
                  <Action icon="delete" onClick={() => setModal("delete")}>
                    Delete everywhere
                  </Action>
                </>
              ) : (
                <>
                  <Action
                    icon="playlist-add-check"
                    disabled={!track.available}
                    onClick={() => {
                      p.enqueue([track], true);
                      setModal(null);
                    }}
                  >
                    Play next
                  </Action>
                  <Action
                    icon="queue-music"
                    disabled={!track.available}
                    onClick={() => {
                      p.enqueue([track], false);
                      setModal(null);
                    }}
                  >
                    Add to queue
                  </Action>
                  <Action
                    icon={track.favourite ? "favorite-filled" : "favorite"}
                    onClick={() =>
                      void edit("favourite", track.id, !track.favourite)
                    }
                  >
                    {track.favourite
                      ? "Remove from favourites"
                      : "Add to favourites"}
                  </Action>
                  <label className="setting">
                    {tr("Shuffle priority")}
                    <select
                      value={track.priority ?? ""}
                      onChange={(e) =>
                        void edit("priority", track.id, e.target.value || null)
                      }
                    >
                      <option value="">Automatic</option>
                      {["low", "medium", "high"].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Action
                    icon="playlist-add"
                    onClick={() => setModal("membership")}
                  >
                    Add to or remove from playlist
                  </Action>
                  {track.artist && (
                    <Action
                      icon="artist"
                      onClick={() => navigate("Artists", artistNames(track)[0])}
                    >
                      Go to artist
                    </Action>
                  )}
                  {track.album && (
                    <Action
                      icon="album"
                      onClick={() => navigate("Albums", track.album)}
                    >
                      Go to album
                    </Action>
                  )}
                  <Action
                    icon="edit"
                    onClick={() => {
                      setDraft({
                        title: track.title,
                        artist: track.artist,
                        album: track.album,
                        albumArtist: track.albumArtist ?? "",
                        disc: String(track.disc ?? ""),
                        number: String(track.number ?? ""),
                        year: String(track.year ?? ""),
                        genres: (track.genres ?? []).join(", "),
                      });
                      setModal("metadata");
                    }}
                  >
                    Edit metadata
                  </Action>
                  <Action icon="image" onClick={() => addArt(track.hash)}>
                    Change artwork
                  </Action>
                  <Action icon="info" onClick={() => setModal("details")}>
                    File details
                  </Action>
                  <Action
                    icon="visibility-off-filled"
                    onClick={() => {
                      void edit("hide", track.id, !track.hidden);
                      setModal(null);
                    }}
                  >
                    {track.hidden ? "Unhide track" : "Hide track"}
                  </Action>
                  <Action
                    icon="delete"
                    onClick={() => {
                      void edit("trash", track.id);
                      setModal(null);
                    }}
                  >
                    Move to Trash
                  </Action>
                </>
              )}
            </>
          )}
          {modal === "membership" && track && (
            <>
              {data?.playlists.map((l) => (
                <label className="setting" key={l.id}>
                  {l.name}
                  <input
                    type="checkbox"
                    checked={l.tracks.includes(track.id)}
                    onChange={() => void edit("playlist-track", l.id, track.id)}
                  />
                </label>
              ))}
              <Action
                icon="add"
                onClick={() => {
                  setInput("");
                  setListModalReturn(true);
                  setModal("create");
                }}
              >
                New playlist
              </Action>
            </>
          )}
          {modal === "metadata" && track && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void edit("metadata", track.id, {
                  ...draft,
                  disc: draft.disc ? Number(draft.disc) : null,
                  number: draft.number ? Number(draft.number) : null,
                  year: draft.year ? Number(draft.year) : null,
                  genres: draft.genres
                    .split(",")
                    .map((v) => v.trim())
                    .filter(Boolean),
                });
                setModal(null);
              }}
            >
              {(
                [
                  "title",
                  "artist",
                  "album",
                  "albumArtist",
                  "genres",
                  "disc",
                  "number",
                  "year",
                ] as const
              ).map((k) => (
                <label key={k}>
                  {
                    {
                      title: "Title",
                      artist: "Artist",
                      album: "Album",
                      albumArtist: "Album artist",
                      genres: "Genres",
                      disc: "Disc number",
                      number: "Track number",
                      year: "Year",
                    }[k]
                  }
                  <input
                    type={
                      ["disc", "number", "year"].includes(k) ? "number" : "text"
                    }
                    min="0"
                    max="99999"
                    required={k === "title"}
                    value={draft[k]}
                    onChange={(e) =>
                      setDraft({ ...draft, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
              <button className="primary" type="submit">
                {tr("Save changes")}
              </button>
              <button
                type="button"
                onClick={() => {
                  void edit("reset-metadata", track.id);
                  setModal(null);
                }}
              >
                Reset to file tags
              </button>
            </form>
          )}
          {modal === "details" && track && (
            <dl>
              {Object.entries({
                Filename: track.filename,
                Format: track.codec,
                Duration: clock(track.duration ?? 0),
                "Sample rate": track.sampleRate
                  ? track.sampleRate + " Hz"
                  : null,
                Channels: track.channels,
                "Bit depth": track.bits || null,
                Bitrate: track.bitrate
                  ? Math.round(track.bitrate / 1000) + " kbps"
                  : null,
                Size: (track.size / 1048576).toFixed(2) + " MB",
                Location: track.path,
                "SHA-256": track.hash,
              })
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
            </dl>
          )}
          {["create", "rename", "save-queue"].includes(modal) && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (modal === "rename" && list) {
                  void edit("rename-playlist", list.id, input);
                  setModal(null);
                } else if (listModalReturn && track && modal === "create") {
                  setListModalReturn(false);
                  void run(async () => {
                    const before = new Set(data?.playlists.map((l) => l.id));
                    const v = await window.music.edit("create-playlist", input);
                    const l = v.playlists.find((l) => !before.has(l.id));
                    return l
                      ? window.music.edit("playlist-track", l.id, track.id)
                      : v;
                  });
                  setModal("membership");
                } else void makeList(modal === "save-queue");
              }}
            >
              <label>
                {tr("Playlist name")}
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!input.trim()}
                type="submit"
              >
                {tr("Save playlist")}
              </button>
            </form>
          )}
          {modal === "delete" && track && (
            <>
              <p>
                The next sync will permanently delete this audio version on your
                paired devices.
              </p>
              <button
                className="danger"
                onClick={() => {
                  void edit("delete", track.id);
                  setModal(null);
                }}
              >
                {tr("Delete on sync")}
              </button>
            </>
          )}
          {modal === "list-delete" && list && (
            <>
              <p>
                {tr("Remove")} {list.name} from your library?
              </p>
              <button
                className="danger"
                onClick={() => {
                  void edit("delete-playlist", list.id);
                  navigate("Playlists");
                }}
              >
                {tr("Delete playlist")}
              </button>
            </>
          )}
          {modal === "clear-queue" && (
            <>
              <p>Stop playback and remove the queued tracks?</p>
              <button
                className="danger"
                onClick={() => {
                  p.clear();
                  setModal(null);
                }}
              >
                {tr("Clear queue")}
              </button>
            </>
          )}
          {modal === "backup" && (
            <>
              <Action
                icon="download"
                onClick={() =>
                  void attempt(async () => {
                    const payload = {
                      app: "Nothing Music",
                      version: 1,
                      appearance,
                      groups: favouriteGroups,
                      tracks: data?.tracks.map((t) => ({
                        hash: t.hash,
                        id: t.id,
                        title: t.title,
                        artist: t.artist,
                        album: t.album,
                        genres: t.genres,
                        year: t.year,
                        disc: t.disc,
                        number: t.number,
                        albumArtist: t.albumArtist,
                        hidden: !!t.hidden,
                        favourite: t.favourite,
                        priority: t.priority,
                      })),
                      playlists: data?.playlists,
                      artists: data?.artists,
                    };
                    const file = new Blob([JSON.stringify(payload)], {
                      type: "application/json",
                    });
                    const url = URL.createObjectURL(file);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "Nothing-Music-backup.json";
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(url), 30000);
                  })
                }
              >
                Export library backup
              </Action>
              <Action icon="upload" onClick={() => backupFile.current?.click()}>
                Import library backup
              </Action>
              <input
                hidden
                type="file"
                accept=".json"
                ref={backupFile}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    if (file.size > 48 * 1024 * 1024)
                      throw Error("Backup is too large.");
                    backupData.current = readBackup(
                      JSON.parse(await file.text()),
                      data?.tracks ?? [],
                    );
                    setModal("restore");
                  } catch (e) {
                    setNotice(String(e));
                    setModal(null);
                  }
                }}
              />
            </>
          )}
          {modal === "restore" && (
            <>
              <p>
                Apply saved tags, favourites and playlists to matching local
                tracks?
              </p>
              {!!backupData.current?.unmatched && (
                <p>
                  {backupData.current.unmatched} unmatched tracks will be
                  skipped.
                </p>
              )}
              <button
                className="primary"
                onClick={() => {
                  void run(async () => {
                    const b = backupData.current;
                    if (!b) return window.music.view();
                    const restoredGroups = new Set(favouriteGroups);
                    const map = new Map(data?.tracks.map((t) => [t.hash, t]));
                    const ids = new Map();
                    for (const row of b.tracks) {
                      const t = map.get(String(row.hash));
                      if (!t) continue;
                      ids.set(row.id, t.id);
                      await window.music.edit("metadata", t.id, row);
                      if (typeof row.hidden === "boolean")
                        await window.music.edit("hide", t.id, row.hidden);
                      if (typeof row.favourite === "boolean")
                        await window.music.edit(
                          "favourite",
                          t.id,
                          row.favourite,
                        );
                      if ("priority" in row)
                        await window.music.edit("priority", t.id, row.priority);
                    }
                    for (const a of b.artists ?? [])
                      if (typeof a === "string")
                        await window.music.edit("artist", a, true);
                    for (const l of b.playlists) {
                      if (
                        typeof l.name !== "string" ||
                        !Array.isArray(l.tracks)
                      )
                        continue;
                      let v = await window.music.view();
                      let present = v.playlists.find(
                        (p) => p.id === l.id || p.name === l.name,
                      );
                      if (!present) {
                        const old = new Set(v.playlists.map((p) => p.id));
                        v = await window.music.edit("create-playlist", l.name);
                        present = v.playlists.find((p) => !old.has(p.id));
                      }
                      if (!present) continue;
                      await window.music.edit("bulk", "playlist", {
                        playlist: present.id,
                        value: true,
                        ids: l.tracks.map((id) => ids.get(id)).filter(Boolean),
                      });
                      if (
                        b.playlistFavourites.includes(l.name) ||
                        b.groups.includes("Playlists:" + l.id)
                      )
                        restoredGroups.add("Playlists:" + present.id);
                    }
                    for (const key of b.groups)
                      if (key.startsWith("Albums:")) restoredGroups.add(key);
                    setFavouriteGroups([...restoredGroups]);
                    save("favouriteGroups", [...restoredGroups]);
                    if (b.appearance && typeof b.appearance === "object") {
                      const saved = Object.fromEntries(
                        Object.entries(b.appearance).filter(([k, v]) =>
                          k === "vinylBackground"
                            ? typeof v === "string" || v === null
                            : k in defaultAppearance && typeof v === typeof defaultAppearance[k as keyof Appearance],
                        ),
                      );
                      if ("atmosphere" in saved && !("vinylBackground" in saved))
                        saved.vinylBackground = null;
                      appearanceUpdate(saved);
                    }
                    return window.music.view();
                  });
                  setModal(null);
                }}
              >
                {tr("Restore")}
              </button>
            </>
          )}
        </Sheet>
      )}
    </div>
  );
}
function Empty({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="empty">
      <Icon name="library-music" size={45} />
      <h2>{tr("No music here yet")}</h2>
      <button className="chip" onClick={onAdd}>
        {tr("Add music folder")}
      </button>
    </div>
  );
}
function Insights({
  version,
  p,
  days,
  play,
}: {
  p: Player;
  version: number;
  days: number;
  play: (t: Track) => void;
}) {
  const sessions = p.recent.filter(
    (x) => x.at >= Date.now() - days * 86400000 && x.seconds >= 1,
  );
  const totals = new Map<string, number>();
  for (const s of sessions)
    totals.set(s.id, (totals.get(s.id) ?? 0) + s.seconds);
  return (
    <>
      <div className="stats">
        <div>
          <strong>
            {Math.round(sessions.reduce((n, e) => n + e.seconds, 0) / 60)}
          </strong>
          {tr("Minutes listened")}
        </div>
        <div>
          <strong>{totals.size}</strong>
          {tr("Tracks played")}
        </div>
        <div>
          <strong>{sessions.length}</strong>
          {tr("Plays")}
        </div>
      </div>
      <h2>{tr("Most played")}</h2>
      {[...totals]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 30)
        .map(([id, secs]) => {
          const t = p.tracks.get(id);
          return t ? (
            <button className="action" key={id} onClick={() => play(t)}>
              <Cover track={t} version={version} />
              <span>
                {t.title}
                <small>{t.artist}</small>
              </span>
              {clock(secs)}
            </button>
          ) : null;
        })}
      {!sessions.length && (
        <p className="muted">Play a track to start your listening history.</p>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
