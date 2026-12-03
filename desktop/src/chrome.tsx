// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { tr } from "./language";
import { save, stored } from "./types";
import { Icon } from "./ui";

const home = ["Home", "home"];
const spotify = ["Spotify", "library-music"];
const favourites = ["Favourites", "favorite"];
const libraryLinks = [
  ["Tracks", "music-note"],
  ["Albums", "album"],
  ["Artists", "artist"],
  ["Genres", "genres"],
  ["Folders", "folder"],
  ["Playlists", "queue-music"],
];
export const tabs = [home, ...libraryLinks, favourites, spotify];
const tools = [
  ["Insights", "bar-chart-4-bars"],
  ["Library Sync", "swap-vert"],
  ["Settings", "settings"],
];
const narrowWindow = matchMedia("(max-width: 820px)");
const subscribeWidth = (fn: () => void) => {
  narrowWindow.addEventListener("change", fn);
  return () => narrowWindow.removeEventListener("change", fn);
};

export function useSidebar() {
  const narrow = useSyncExternalStore(
    subscribeWidth,
    () => narrowWindow.matches,
  );
  const [collapsed, setCollapsed] = useState(() =>
    stored("sidebarCollapsed", false),
  );
  const [drawer, setDrawer] = useState(false);
  const toggleButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!narrow) setDrawer(false);
  }, [narrow]);
  const overlay = narrow && drawer;
  function toggle() {
    if (narrow) {
      setDrawer((open) => !open);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    save("sidebarCollapsed", next);
  }
  function dismiss(restoreFocus = false) {
    setDrawer(false);
    if (restoreFocus) toggleButton.current?.focus();
  }
  return {
    expanded: narrow ? drawer : !collapsed,
    smallRail: narrow || collapsed,
    overlay,
    toggle,
    dismiss,
    toggleButton,
  };
}
type SidebarState = ReturnType<typeof useSidebar>;

export function TitleBar({
  compact,
  sidebar,
  search,
}: {
  compact: boolean;
  sidebar: SidebarState;
  search: () => void;
}) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let mounted = true;
    const remove = window.music.onMaximized(setMaximized);
    void window.music.window("isMaximized").then((v) => {
      if (mounted) setMaximized(v);
    });
    return () => {
      mounted = false;
      remove();
    };
  }, []);
  return (
    <header className="titlebar">
      <div className="title-actions">
        {!compact && (
          <button
            ref={sidebar.toggleButton}
            className="sidebar-toggle"
            onClick={sidebar.toggle}
            aria-controls="desktop-sidebar"
            aria-expanded={sidebar.expanded}
            aria-label={tr(
              sidebar.expanded ? "Collapse sidebar" : "Expand sidebar",
            )}
            title={
              tr(sidebar.expanded ? "Collapse sidebar" : "Expand sidebar") +
              " (Ctrl+B)"
            }
          >
            <Icon name="sidebar-toggle" size={18} />
          </button>
        )}
        {!compact && (
          <button
            className="top-search"
            onClick={search}
            aria-label={tr("Search library")}
            title={tr("Search library") + " (Ctrl+F)"}
          >
            <Icon name="search" size={15} />
            <span>{tr("Search library")}</span>
            <kbd aria-hidden="true">Ctrl F</kbd>
          </button>
        )}
      </div>
      <div className="window-controls">
        <button
          aria-label={tr("Minimise window")}
          title={tr("Minimise window")}
          onClick={() => void window.music.window("minimize")}
        >
          <Icon name="minimise" size={15} />
        </button>
        {!compact && (
          <button
            aria-label={tr(maximized ? "Restore window" : "Maximise window")}
            title={tr(maximized ? "Restore window" : "Maximise window")}
            onClick={() => void window.music.window("maximize")}
          >
            <Icon name={maximized ? "restore" : "maximise"} size={15} />
          </button>
        )}
        <button
          className="window-close"
          aria-label={tr("Close window")}
          title={tr("Close window")}
          onClick={() => void window.music.window("close")}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </header>
  );
}

export function Sidebar({
  sidebar,
  section,
  navigate,
}: {
  sidebar: SidebarState;
  section: string;
  navigate: (name: string) => void;
}) {
  const link = ([name, icon]: string[]) => {
    const active = section === name;
    return (
      <button
        key={name}
        type="button"
        className="nav-link"
        aria-current={active ? "page" : undefined}
        aria-label={tr(name)}
        title={sidebar.expanded ? undefined : tr(name)}
        onClick={() => navigate(name)}
      >
        <Icon name={icon} size={19} />
        <span className="nav-label">{tr(name)}</span>
      </button>
    );
  };
  return (
    <>
      {sidebar.overlay && (
        <button
          className="nav-scrim"
          tabIndex={-1}
          aria-label={tr("Close sidebar")}
          onClick={() => sidebar.dismiss(true)}
        />
      )}
      <aside
        id="desktop-sidebar"
        className="sidebar"
        aria-label={tr("Sidebar")}
      >
        <nav aria-label={tr("Navigation")}>
          <div className="nav-group quick-links">
            {link(home)}
            {link(["Now playing", "graphic-eq"])}
            {link(favourites)}
            {link(spotify)}
          </div>
          <div
            className="nav-group library-links"
            role="group"
            aria-label={tr("Library")}
          >
            <span className="nav-heading" aria-hidden="true">
              {tr("Library")}
            </span>
            {libraryLinks.map(link)}
          </div>
          <div className="nav-group utility-links">{tools.map(link)}</div>
        </nav>
      </aside>
    </>
  );
}
