// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import type { SpotifyTrack } from "../../mobile/src/modules/spotify/api";
import { readLocalLyrics } from "../../mobile/src/modules/spotify/local-lyrics";
import type { Player } from "./player";

export function SpotifyLocalLyrics({ track, library }: { track: SpotifyTrack; library: Player }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setText("");
    const available = Array.from(library.tracks.values()).filter((t) => t.available && !t.hidden && !t.trash);
    readLocalLyrics(track, available, (t) => window.music.lyrics(t.hash)).then(
      (result) => { if (active) setText(result); },
      () => { if (active) setText("Could not read lyrics from your local library."); },
    );
    return () => { active = false; };
  }, [open, track, library]);
  return <>
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
      Lyrics from your library
    </button>
    {open && <div role="region" aria-label="Lyrics from your library" aria-busy={!text} tabIndex={0}
      style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "32vh", overflowY: "auto", lineHeight: 1.6 }}>
      {text || "Reading local lyrics…"}
    </div>}
  </>;
}
