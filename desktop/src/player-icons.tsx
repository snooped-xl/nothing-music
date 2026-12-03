// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactElement } from "react";

// Optical 24-unit grid for the navigation, transport and frameless window.
export const playerIcons: Record<string, ReactElement> = {
  "volume-low": <path d="M4 9h4l5-4v14l-5-4H4zM16 9.3a4 4 0 0 1 0 5.4" />,
  "volume-high": <path d="M3 9h4l5-4v14l-5-4H3zM15 8.5a5 5 0 0 1 0 7m2.8-10a9 9 0 0 1 0 13" />,
  "volume-off": <path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6" />,
  home: (
    <path d="m3.5 10 7.1-6a2.2 2.2 0 0 1 2.8 0l7.1 6v8.5a2 2 0 0 1-2 2h-4V15a1 1 0 0 0-1-1h-3a1 1 0 0 0-1 1v5.5h-4a2 2 0 0 1-2-2Z" />
  ),
  "graphic-eq": <path d="M3.5 10v4m4-8v12m4.5-15v18m4.5-14v10m4-7v4" />,
  favorite: (
    <path d="M12 20.3 4.3 13a5.3 5.3 0 0 1 7.7-7.2 5.3 5.3 0 0 1 7.7 7.2Z" />
  ),
  "favorite-filled": (
    <path
      fill="currentColor"
      d="M12 20.3 4.3 13a5.3 5.3 0 0 1 7.7-7.2 5.3 5.3 0 0 1 7.7 7.2Z"
    />
  ),
  "music-stream": (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <path
        d="M9.8 8.6a.35.35 0 0 1 .55-.3l5.2 3.4a.36.36 0 0 1 0 .6l-5.2 3.4a.35.35 0 0 1-.55-.3Z"
        fill="currentColor"
      />
    </>
  ),
  "music-note": (
    <>
      <path d="M8.7 16.6V6.9l11-2.5v9.8m-11-4.6 11-2.5" />
      <ellipse cx="6.2" cy="17.7" rx="2.7" ry="2.1" />
      <ellipse cx="17.2" cy="15.2" rx="2.7" ry="2.1" />
    </>
  ),
  album: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M6.1 11a6 6 0 0 1 4.1-4.7m7.7 6.7a6 6 0 0 1-4.1 4.7" />
    </>
  ),
  artist: (
    <>
      <circle cx="10" cy="8.2" r="3.3" />
      <path d="M3.7 20v-2a5 5 0 0 1 5-5h2.6a5 5 0 0 1 4.1 2.2m2.5-9.5a3.3 3.3 0 0 1 0 5.2m-.8 3.1a4.6 4.6 0 0 1 3.2 4.4V20" />
    </>
  ),
  genres: (
    <>
      <path d="m7.3 3 4.1 6.5H3.2Z" />
      <circle cx="17.4" cy="7" r="3.2" />
      <rect x="3.6" y="13.1" width="6.6" height="6.6" rx="1.4" />
      <path d="m17.2 12.6 3.9 3.9-3.9 4-4-4Z" />
    </>
  ),
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4l2.4 2.6H19a2 2 0 0 1 2 2v7.9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  ),
  "queue-music": (
    <>
      <path d="M3.5 6h13m-13 5H12m-8.5 5H9m7.8.6V10l4.2-1" />
      <ellipse cx="14.5" cy="18" rx="2.4" ry="2" />
    </>
  ),
  "bar-chart-4-bars": <path d="M4 19.5v-6m5.3 6V7m5.4 12.5V10m5.3 9.5V4" />,
  "swap-vert": (
    <path d="M3.5 11a8.5 8.5 0 0 1 14-5L20 8m-5.5 0H20V2.5m.5 10.5a8.5 8.5 0 0 1-14 5L4 16m5.5 0H4v5.5" />
  ),
  settings: (
    <>
      <path d="m9.8 3-.6 2.1-1.9 1.1-2.1-.5L3 9.5l1.5 1.6v2L3 14.7l2.2 3.8 2.1-.5 1.9 1.1.6 2.1h4.4l.6-2.1 1.9-1.1 2.1.5 2.2-3.8-1.5-1.6v-2L21 9.5l-2.2-3.8-2.1.5-1.9-1.1-.6-2.1Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "sidebar-toggle": (
    <>
      <rect x="2.8" y="4.8" width="18.4" height="14.4" rx="2.7" />
      <path d="M9 5v14" />
    </>
  ),
  search: (
    <>
      <circle cx="10.4" cy="10.4" r="6.3" />
      <path d="m15.1 15.1 5.3 5.3" />
    </>
  ),
  minimise: <path d="M4.3 12h15.4" />,
  maximise: <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="1.8" />,
  restore: (
    <>
      <path d="M9 4.5h9a1.6 1.6 0 0 1 1.6 1.6V15" />
      <rect x="4.4" y="8.4" width="11.2" height="11.2" rx="1.5" />
    </>
  ),
  close: <path d="m5.6 5.6 12.8 12.8m0-12.8L5.6 18.4" />,
  shuffle: (
    <>
      <path d="M3.5 6.5h2.7c3.5 0 7.5 11 11.1 11h3.2m-3-3 3 3-3 3M3.5 17.5h2.7c1.2 0 2.7-1.6 4-3.6m3.5-4.5c1.3-1.7 2.5-2.9 3.6-2.9h3.2m-3-3 3 3-3 3" />
    </>
  ),
  repeat: (
    <path d="m16.9 2.9 3.3 3.3-3.3 3.3m-13.1 3v-2.2a4.1 4.1 0 0 1 4.1-4.1h12M7.1 21.2l-3.3-3.3 3.3-3.3m13.1-3.1v2.3a4.1 4.1 0 0 1-4.1 4.1h-12" />
  ),
  "repeat-one": (
    <>
      <path d="m17 3 3.2 3.2L17 9.4m-13.2 3v-2a4.2 4.2 0 0 1 4.2-4.2h12m-13 15-3.2-3.3 3.2-3.2m13.2-3.1v2.1A4.2 4.2 0 0 1 16 18H4" />
      <path d="m10.8 10.7 1.8-1v4.6" />
    </>
  ),
  "skip-previous-filled": (
    <>
      <path
        d="M17.7 5.6a.9.9 0 0 0-1.4-.75L7.5 11a1.15 1.15 0 0 0 0 1.9l8.8 6.2a.9.9 0 0 0 1.4-.75Z"
        fill="currentColor"
        stroke="none"
      />
      <path d="M5.8 5.9v12.2" strokeWidth="2.8" />
    </>
  ),
  "skip-next-filled": (
    <>
      <path
        d="M6.3 5.6a.9.9 0 0 1 1.4-.75l8.8 6.2a1.15 1.15 0 0 1 0 1.9l-8.8 6.2a.9.9 0 0 1-1.4-.75Z"
        fill="currentColor"
        stroke="none"
      />
      <path d="M18.2 5.9v12.2" strokeWidth="2.8" />
    </>
  ),
  "play-arrow-filled": (
    <path
      d="M6.6 4.7a1.3 1.3 0 0 1 2-.99l11.1 7.1a1.4 1.4 0 0 1 0 2.38l-11.1 7.1a1.3 1.3 0 0 1-2-.99Z"
      fill="currentColor"
      stroke="none"
    />
  ),
  "pause-filled": (
    <g fill="currentColor" stroke="none">
      <rect x="6.4" y="4.5" width="4" height="15" rx="1.4" />
      <rect x="13.6" y="4.5" width="4" height="15" rx="1.4" />
    </g>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.7" r="7.4" />
      <path d="M9.5 2.7h5m-2.5 4v-2m0 8.8 2.7-3.1m3.4-5.1 1.6 1.6" />
    </>
  ),
  lyrics: (
    <>
      <path d="M19.3 4H4.7a1.7 1.7 0 0 0-1.7 1.7v11a1.7 1.7 0 0 0 1.7 1.7h2.1v3L11 18.4h8.3a1.7 1.7 0 0 0 1.7-1.7v-11A1.7 1.7 0 0 0 19.3 4Z" />
      <path d="M7 9h10m-10 4h6" />
    </>
  ),
  "view-agenda": (
    <>
      <rect x="3" y="4.3" width="18" height="6.2" rx="2" />
      <path d="M4 15h16M4 19.5h12" />
    </>
  ),
  "keyboard-arrow-down": <path d="m5.7 9 6.3 6 6.3-6" />,
  "more-vert": (
    <g fill="currentColor" stroke="none">
      {[5, 12, 19].map((y) => (
        <circle key={y} cx="12" cy={y} r="1.55" />
      ))}
    </g>
  ),
  "more-horiz": (
    <g fill="currentColor" stroke="none">
      {[5, 12, 19].map((x) => (
        <circle key={x} cx={x} cy="12" r="1.55" />
      ))}
    </g>
  ),
};
