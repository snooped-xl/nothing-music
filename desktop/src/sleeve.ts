// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useState } from "react";
import { coverPaletteCache, DEFAULT_VINYL_PALETTE, vinylPaletteFromPixels, type VinylPalette } from "../../mobile/src/modules/vinyl-visuals/palette";
import { playbackGradient, playbackTheme, PLAYBACK_FADE_IN_MS, PLAYBACK_FADE_OUT_MS } from "../../mobile/src/modules/vinyl-visuals/playback-colours";

const palettes = coverPaletteCache();

function getCoverPalette(artwork: string) {
  return palettes.read(artwork, async () => {
    // A record request returns an empty response for missing covers, so the app glyph never becomes a palette.
    const visible = document.querySelector<HTMLImageElement>(".record-touch .label img");
    let image: HTMLImageElement;
    if (visible && visible.getAttribute("src") === artwork) {
      image = visible;
    } else {
      image = new Image();
      image.decoding = "async";
      image.src = artwork;
    }
    if (!image.complete || !image.naturalWidth) await image.decode();
    if (!image.naturalWidth) return undefined;

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(image, 0, 0, 48, 48);
    return vinylPaletteFromPixels(ctx.getImageData(0, 0, 48, 48).data);
  });
}

/** Keep the last resolved inks visible while the next image decodes. */
export function useCoverPalette(artwork?: string | null) {
  const [resolved, setResolved] = useState<VinylPalette>(DEFAULT_VINYL_PALETTE);
  useEffect(() => {
    if (!artwork) {
      setResolved(DEFAULT_VINYL_PALETTE);
      return;
    }
    let current = true;
    void getCoverPalette(artwork).then(value => {
      if (current) setResolved(value ?? DEFAULT_VINYL_PALETTE);
    });
    return () => { current = false; };
  }, [artwork]);
  return artwork ? palettes.peek(artwork) ?? resolved : DEFAULT_VINYL_PALETTE;
}

const idle = playbackTheme();
const roles = {
  bg: "background", panel: "panel", layer: "layer", hover: "raised", chrome: "chrome", ink: "ink",
  muted: "muted", line: "outlineVariant", outline: "outline", primary: "primary", "on-primary": "onPrimary",
  secondary: "secondary", tertiary: "tertiary", accent: "accent",
} as const;
const pigments = ["primary", "secondary", "tertiary"] as const;
let registered = false;
function registerColours() {
  if (registered) return;
  registered = true;
  // Typed root colours interpolate once and are inherited by portal dialogs and every page.
  for (const [name, role] of Object.entries(roles)) {
    CSS.registerProperty({ name: "--playback-" + name, syntax: "<color>", inherits: true, initialValue: idle[role] });
  }
  for (const name of Object.keys(playbackGradient())) {
    CSS.registerProperty({ name: "--wash-" + name, syntax: "<color>", inherits: true, initialValue: "#000000" });
  }
  for (const name of pigments) {
    CSS.registerProperty({ name: "--sleeve-" + name, syntax: "<color>", inherits: true, initialValue: DEFAULT_VINYL_PALETTE[name] });
  }
}

export function usePlaybackTheme(playing: boolean, palette: VinylPalette) {
  useLayoutEffect(() => {
    registerColours();
    const root = document.documentElement;
    const theme = playing ? playbackTheme(palette) : idle;
    root.dataset.playback = playing ? "playing" : "paused";
    root.style.setProperty("--playback-duration", (playing ? PLAYBACK_FADE_IN_MS : PLAYBACK_FADE_OUT_MS) + "ms");
    for (const [name, colour] of Object.entries(playbackGradient(playing ? palette : null))) {
      root.style.setProperty("--wash-" + name, colour);
    }
    for (const [name, role] of Object.entries(roles)) root.style.setProperty("--playback-" + name, theme[role]);
    for (const name of pigments) root.style.setProperty("--sleeve-" + name, palette[name]);
  }, [playing, palette]);
}
