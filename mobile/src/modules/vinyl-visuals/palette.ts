// SPDX-License-Identifier: AGPL-3.0-only

/** Artwork colours ordered by their role in the visualiser, from the field to the brightest ink. */
export interface VinylPalette {
  background: string;
  shadow: string;
  primary: string;
  secondary: string;
  tertiary: string;
  highlight: string;
}

export const DEFAULT_VINYL_PALETTE: VinylPalette = {
  background: "#14171a",
  shadow: "#252c30",
  primary: "#a4b6be",
  secondary: "#798c96",
  tertiary: "#c4cbd0",
  highlight: "#e9edee",
};

interface Pigment {
  r: number;
  g: number;
  b: number;
  weight: number;
}

const limit = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));

function hsl(r: number, g: number, b: number) {
  const top = Math.max(r, g, b),
    bottom = Math.min(r, g, b);
  const chroma = top - bottom;
  const light = (top + bottom) / 510;
  if (!chroma) return { hue: 0, sat: 0, light, chroma: 0 };
  const channel =
    top === r
      ? (g - b) / chroma
      : top === g
        ? 2 + (b - r) / chroma
        : 4 + (r - g) / chroma;
  const hue = (60 * channel + 360) % 360;
  const sat = chroma / (255 * (1 - Math.abs(2 * light - 1)));
  return { hue, sat, light, chroma: chroma / 255 };
}

function colour(hue: number, sat: number, light: number) {
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * limit(value))
      .toString(16)
      .padStart(2, "0");
  };
  return "#" + channel(0) + channel(8) + channel(4);
}

function distance(a: number, b: number) {
  return Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
}

function combine(bucket: Pigment, p: Pigment) {
  bucket.weight += p.weight;
  bucket.r += p.r * p.weight;
  bucket.g += p.g * p.weight;
  bucket.b += p.b * p.weight;
}

/** Group nearby hues before ranking them so a small vivid detail can survive a charcoal or white sleeve. */
export function vinylPaletteFromSwatches(
  swatches: readonly Pigment[],
): VinylPalette {
  let total = 0,
    lightSum = 0;
  const buckets = new Map<number, Pigment & { coverage: number }>();
  for (const p of swatches) {
    if (!(p.weight > 0)) continue;
    const c = hsl(p.r, p.g, p.b);
    total += p.weight;
    lightSum += c.light * p.weight;
    if (c.chroma < 0.045 || c.sat < 0.1) continue;
    const bin = Math.round(c.hue / 15) % 24;
    let group = buckets.get(bin);
    if (!group) {
      group = { r: 0, g: 0, b: 0, weight: 0, coverage: 0 };
      buckets.set(bin, group);
    }
    group.coverage += p.weight;
    // Keep the ink colour, even when most of that hue is shaded nearly grey.
    combine(group, { ...p, weight: p.weight * (0.045 + c.chroma) ** 2.8 });
  }
  if (!total) return DEFAULT_VINYL_PALETTE;
  const luminance = lightSum / total;
  const candidates = [...buckets.values()]
    .filter((p) => p.coverage >= total * 0.0025)
    .map((p) => {
      const c = hsl(p.r / p.weight, p.g / p.weight, p.b / p.weight);
      return { ...c, rank: (p.coverage / total) ** 0.48 * (0.14 + c.chroma) };
    })
    .sort((a, b) => b.rank - a.rank);

  if (!candidates.length) {
    const grey = (l: number) => colour(0, 0, l);
    return {
      background: grey(0.055 + 0.055 * luminance),
      shadow: grey(0.12 + 0.11 * luminance),
      primary: grey(0.53 + 0.24 * luminance),
      secondary: grey(0.37 + 0.24 * luminance),
      tertiary: grey(0.66 + 0.19 * luminance),
      highlight: grey(0.85 + 0.12 * luminance),
    };
  }
  const first = candidates[0]!;
  const distinct = (a: typeof first, b: typeof first) => {
    const angle = distance(a.hue, b.hue);
    return angle >= 32 || (angle >= 12 && Math.abs(a.light - b.light) >= 0.16);
  };
  const second = candidates.find((c) => distinct(c, first));
  const third =
    second &&
    (candidates.find(
      (c) =>
        distance(c.hue, first.hue) >= 32 && distance(c.hue, second.hue) >= 32,
    ) ??
      candidates.find((c) => distinct(c, first) && distinct(c, second)));
  const b = second ?? first,
    c = third ?? second ?? first;
  const light = [first, b, c].reduce((a, v) => (v.light > a.light ? v : a));
  return {
    background: colour(first.hue, first.sat * 0.49, 0.058 + 0.047 * luminance),
    shadow: colour(b.hue, b.sat * 0.51, 0.135 + 0.065 * luminance),
    primary: colour(
      first.hue,
      limit(0.04 + first.sat * 0.94),
      limit(first.light, 0.51, 0.73),
    ),
    secondary: colour(
      b.hue,
      limit(0.04 + b.sat * 0.92),
      second ? limit(b.light, 0.51, 0.73) : 0.41,
    ),
    tertiary: colour(
      c.hue,
      c.sat * (third ? 0.86 : 0.51),
      third ? limit(c.light, 0.51, 0.75) : 0.73,
    ),
    highlight: colour(light.hue, light.sat * 0.72, 0.85 + 0.06 * luminance),
  };
}

/** Samples carry straight-alpha 8-bit RGBA. Transparent padding contributes no colour. */
export function vinylPaletteFromPixels(rgba: ArrayLike<number>): VinylPalette {
  const bins = new Map<number, Pigment>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const weight = (rgba[i + 3] ?? 0) / 255;
    if (weight < 0.1) continue;
    const r = rgba[i]!,
      g = rgba[i + 1]!,
      b = rgba[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let bin = bins.get(key);
    if (!bin) {
      bin = { r: 0, g: 0, b: 0, weight: 0 };
      bins.set(key, bin);
    }
    combine(bin, { r, g, b, weight });
  }
  for (const bin of bins.values()) {
    bin.r /= bin.weight;
    bin.g /= bin.weight;
    bin.b /= bin.weight;
  }
  return vinylPaletteFromSwatches([...bins.values()]);
}

/** Deduplicate decoding across the picker and player. Keep failures retryable. */
export function coverPaletteCache() {
  const ready = new Map<string, VinylPalette>();
  const pending = new Map<string, Promise<VinylPalette | undefined>>();
  function peek(key: string) {
    return ready.get(key);
  }
  function read(key: string, decode: () => Promise<VinylPalette | undefined>) {
    const cached = ready.get(key);
    if (cached) {
      ready.delete(key);
      ready.set(key, cached);
      return Promise.resolve(cached);
    }
    const inflight = pending.get(key);
    if (inflight) return inflight;
    const result = Promise.resolve()
      .then(decode)
      .then((palette) => {
        if (palette) {
          ready.set(key, palette);
          if (ready.size > 64) ready.delete(ready.keys().next().value!);
        }
        return palette;
      })
      .catch(() => undefined)
      .finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  }
  return { peek, read };
}
