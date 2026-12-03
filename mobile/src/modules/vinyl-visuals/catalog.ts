// SPDX-License-Identifier: AGPL-3.0-only

export const VINYL_BACKGROUNDS = [
  { id: "none", label: "No background" },
  { id: "atmosphere", label: "Atmosphere" },
  { id: "drift", label: "Drift" },
  { id: "pulse", label: "Pulse" },
  { id: "halo", label: "Halo" },
  { id: "spectrum", label: "Spectrum" },
  { id: "dither", label: "Dither" },
  { id: "aurora", label: "Aurora" },
  { id: "orbits", label: "Prism" },
  { id: "contours", label: "Moiré" },
  { id: "starlight", label: "Afterglow" },
  { id: "caustics", label: "Caustics" },
  { id: "eclipse", label: "Eclipse" },
  { id: "parallax", label: "Parallax" },
  { id: "orrery", label: "Orrery" },
  { id: "riso", label: "Risograph" },
  { id: "loom", label: "Loom" },
  { id: "tessera", label: "Tessera" },
  { id: "ripple", label: "Ripple Tank" },
] as const;

export type VinylBackground = (typeof VINYL_BACKGROUNDS)[number]["id"];
export type ReactiveBackground = Exclude<
  VinylBackground,
  "none" | "atmosphere"
>;

export function isVinylBackground(value: unknown): value is VinylBackground {
  return VINYL_BACKGROUNDS.some(({ id }) => id === value);
}

export function isReactiveBackground(
  value: VinylBackground,
): value is ReactiveBackground {
  return value !== "none" && value !== "atmosphere";
}

export interface VinylFrame {
  /** Low to high, spaced logarithmically. All measurements are in [0, 1]. */
  bands: readonly number[];
  peaks?: readonly number[];
  bass: number;
  mid: number;
  treble: number;
  level: number;
  beat: number;
}

export const SILENT_VINYL_FRAME: VinylFrame = {
  bands: [],
  bass: 0,
  mid: 0,
  treble: 0,
  level: 0,
  beat: 0,
};

const unit = (value: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

export function vinylFrameFromBands(
  bands: readonly number[],
  level?: number,
  beat?: number,
): VinylFrame {
  // With a 40 Hz–16 kHz logarithmic analyser, these boundaries are ~220 Hz and 2.4 kHz.
  const lowEnd = Math.max(1, Math.round(bands.length * 0.285));
  const midEnd = Math.max(lowEnd, Math.round(bands.length * 0.685));
  const totals = [0, 0, 0];
  const counts = [0, 0, 0];
  for (let i = 0; i < bands.length; i++) {
    const index = i < lowEnd ? 0 : i < midEnd ? 1 : 2;
    const value = unit(bands[i] ?? 0);
    totals[index] = (totals[index] ?? 0) + value * value;
    counts[index] = (counts[index] ?? 0) + 1;
  }
  const rms = (index: number) =>
    Math.sqrt((totals[index] ?? 0) / Math.max(1, counts[index] ?? 0));
  const bass = rms(0),
    mid = rms(1),
    treble = rms(2);
  return {
    bands,
    bass,
    mid,
    treble,
    level: unit(level ?? bass * 0.4 + mid * 0.38 + treble * 0.22),
    beat: unit(beat ?? bass),
  };
}

// This specimen is only used for gallery thumbnails. A live player with no input gets silence.
export const VINYL_PREVIEW_FRAME = vinylFrameFromBands(
  Array.from({ length: 40 }, (_, i) =>
    unit(
      0.16 +
        0.46 * Math.exp(-i / 19) +
        0.27 * Math.sin(i * 0.51 + 0.2) +
        0.21 * Math.cos(i * 1.17) +
        0.19 * Math.exp(-((i - 29) ** 2) / 16),
    ),
  ),
  0.72,
  0.66,
);

/** A short crest hold followed by a linear decay, in seconds of active playback. */
export function createVinylPeakMeter() {
  let peaks: number[] = [],
    heldUntil: number[] = [],
    lastTime = 0;
  function reset() {
    peaks = [];
    heldUntil = [];
    lastTime = 0;
  }
  function update(frame: VinylFrame, time: number): VinylFrame {
    if (time < lastTime || peaks.length !== frame.bands.length) reset();
    for (let i = 0; i < frame.bands.length; i++) {
      const amplitude = unit(frame.bands[i] ?? 0);
      const hold = heldUntil[i] ?? time;
      const decayed =
        (peaks[i] ?? 0) - 0.68 * Math.max(0, time - Math.max(hold, lastTime));
      if (amplitude >= decayed) {
        peaks[i] = amplitude;
        heldUntil[i] = time + 0.28;
      } else {
        peaks[i] = decayed;
      }
    }
    lastTime = time;
    return { ...frame, peaks: peaks.slice() };
  }
  return { update, reset };
}
