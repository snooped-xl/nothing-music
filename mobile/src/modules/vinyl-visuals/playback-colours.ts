// SPDX-License-Identifier: AGPL-3.0-only
import { mix } from "./geometry";
import type { VinylPalette } from "./palette";

export const PLAYBACK_FADE_IN_MS = 480;
export const PLAYBACK_FADE_OUT_MS = 680;

type Hex = `#${string}`;
const tint = (a: string, b: string, weight: number) => mix(a, b, weight) as Hex;

const paused = {
  background: "#000000",
  chrome: "#000000",
  layer: "#0b0b0b",
  panel: "#141414",
  raised: "#252525",
  outline: "#777777",
  outlineVariant: "#343434",
  ink: "#f5f5f5",
  muted: "#bcbcbc",
  primary: "#e8e8e8",
  onPrimary: "#141414",
  secondary: "#c8c8c8",
  onSecondary: "#141414",
  tertiary: "#adadad",
  accent: "#dedede",
} satisfies Record<string, Hex>;

export type PlaybackTheme = { [K in keyof typeof paused]: Hex };

function luminance(hex: string) {
  function channel(index: number) {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }
  return channel(1) * 0.2126 + channel(3) * 0.7152 + channel(5) * 0.0722;
}

// Lift a dark ink only as far as necessary for controls on the brightest surface.
function legible(ink: string, surface: string, ratio: number): Hex {
  const target = (luminance(surface) + 0.05) * ratio - 0.05;
  if (luminance(ink) >= target) return ink as Hex;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 8; i++) {
    const weight = (lo + hi) / 2;
    if (luminance(tint(ink, "#ffffff", weight)) < target) lo = weight;
    else hi = weight;
  }
  return tint(ink, "#ffffff", hi);
}

/** Shared surface and control colours. Pass the neutral sleeve for playing audio without artwork. */
export function playbackTheme(p?: VinylPalette | null): PlaybackTheme {
  if (!p) return paused;
  const background = tint(p.background, p.primary, 0.11);
  const chrome = tint(p.background, p.secondary, 0.17);
  const layer = tint(background, p.secondary, 0.13);
  const panel = tint(layer, p.primary, 0.12);
  const raised = tint(panel, p.highlight, 0.1);
  const brightest = [background, chrome, layer, panel, raised].reduce((a, b) =>
    luminance(a) >= luminance(b) ? a : b,
  );
  const primary = legible(p.primary, brightest, 4.5);
  const secondary = legible(p.secondary, brightest, 4.5);
  const tertiary = legible(p.tertiary, brightest, 4.5);
  return {
    background,
    chrome,
    layer,
    panel,
    raised,
    ink: legible(tint(p.highlight, "#ffffff", 0.66), brightest, 7),
    muted: legible(tint(p.highlight, p.tertiary, 0.33), brightest, 4.5),
    outline: legible(tint(p.tertiary, p.highlight, 0.16), brightest, 3),
    outlineVariant: tint(raised, p.tertiary, 0.23),
    primary,
    onPrimary: "#101010",
    secondary,
    onSecondary: "#101010",
    tertiary,
    accent: primary,
  };
}

/** Three broad washes for navigation and library surfaces. Each stays dark enough for foreground text. */
export function playbackGradient(p?: VinylPalette | null) {
  if (!p)
    return { lead: "#000000", middle: "#000000", trail: "#000000" } as const;
  return {
    lead: tint(p.background, p.primary, 0.26),
    middle: tint(p.background, p.tertiary, 0.08),
    trail: tint(p.background, p.secondary, 0.21),
  };
}
