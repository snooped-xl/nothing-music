// SPDX-License-Identifier: AGPL-3.0-only
import { mix } from "./geometry";
import type { VinylPalette } from "./palette";
import { PLAYBACK_FADE_IN_MS } from "./playback-colours";

/** Retarget a live sleeve from its visible colours, even halfway through a previous change. */
export function sleeveTransition(initial: VinylPalette) {
  let from = initial;
  let to = initial;
  let start = 0;
  let duration = 0;
  function sample(now: number): VinylPalette {
    if (duration <= 0 || now >= start + duration) return to;
    const u = Math.max(0, (now - start) / duration);
    if (!u) return from;
    const t = u * u * (3 - 2 * u);
    return {
      background: mix(from.background, to.background, t),
      shadow: mix(from.shadow, to.shadow, t),
      primary: mix(from.primary, to.primary, t),
      secondary: mix(from.secondary, to.secondary, t),
      tertiary: mix(from.tertiary, to.tertiary, t),
      highlight: mix(from.highlight, to.highlight, t),
    };
  }
  return {
    sample,
    until: () => start + duration,
    set(next: VinylPalette, now: number, ms = PLAYBACK_FADE_IN_MS) {
      if (next === to && ms > 0) return;
      from = sample(now);
      to = next;
      start = now;
      duration = from === next ? 0 : ms;
    },
  };
}
