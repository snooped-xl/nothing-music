// SPDX-License-Identifier: AGPL-3.0-only
import type { VinylFrame } from "./catalog";
import {
  TAU,
  band,
  circle,
  line,
  mix,
  num,
  polar,
  rect,
  trace,
  xy,
} from "./geometry";
import type { Drawing, Point } from "./geometry";
import type { VinylPalette } from "./palette";

/** A continuous sleeve-coloured ground shared by the two instrument faces. */
function instrumentGround(g: Drawing, p: VinylPalette, f: VinylFrame) {
  g.wash(
    g.linear("ground", g.left, g.top, g.left + g.width, g.top + g.height, [
      [0, mix(p.shadow, p.secondary, 0.15), 1],
      [0.45, p.background, 1],
      [1, mix(p.shadow, p.primary, 0.12), 1],
    ]),
  );
  g.glow("bearing", -25, 10, 166, p.primary, 0.13 + f.bass * 0.13);
}

export function drift(
  g: Drawing,
  f: VinylFrame,
  t: number,
  p: VinylPalette,
  preview: boolean,
) {
  const a = t * 0.105;
  // The live image behind this transparent glaze supplies the sleeve's own blurred details.
  g.wash(p.shadow, preview ? 1 : 0.22);
  const centres = [
    [
      g.left + g.width * (0.18 + 0.08 * Math.sin(a)),
      g.top + g.height * (0.28 + 0.06 * Math.cos(a)),
      0.47,
    ],
    [
      g.left + g.width * (0.72 + 0.055 * Math.cos(a * 0.71)),
      g.top + g.height * (0.68 + 0.07 * Math.sin(a)),
      0.51,
    ],
    [55 + 28 * Math.sin(a), -90 + 18 * Math.cos(a * 0.64), 0.29],
  ];
  const colours = [p.primary, p.secondary, p.tertiary];
  const amplitudes = [f.bass, f.mid, f.treble];
  centres.forEach(([x, y, spread], i) => {
    const signal = amplitudes[i]!;
    g.glow(
      "pigment" + i,
      x!,
      y!,
      (Math.max(g.width, g.height) * spread! + 35) * (1 + 0.07 * signal),
      colours[i]!,
      (preview ? 0.65 : 0.36) + 0.19 * signal,
    );
  });
  g.glow(
    "halation",
    -44 + Math.sin(a) * 13,
    -50,
    150,
    p.highlight,
    0.035 + f.level * 0.12,
  );
}

export function pulse(g: Drawing, f: VinylFrame, p: VinylPalette) {
  instrumentGround(g, p, f);
  const rim = g.linear("edge", -109, -79, 110, 95, [
    [0, p.secondary, 1],
    [0.34, p.highlight, 1],
    [0.6, p.primary, 1],
    [1, p.tertiary, 1],
  ]);
  g.stroke(circle(0, 0, 102.2), rim, 0.75, 0.68);
  let underprint = "",
    bars = "",
    crests = "",
    registration = "";
  // Symmetrical low end at the foot of the platter; harmonics fan upwards on both sides.
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * TAU + Math.PI / 2;
    const frequency = Math.min(i, 128 - i) / 64;
    const strength = band(f, frequency);
    const length =
      2.5 + 31 * strength + 8 * Math.max(0, 1 - 2 * frequency) * f.beat;
    const tip = 105.5 + length;
    bars += line(...polar(a, 105.5), ...polar(a, tip));
    underprint += line(...polar(a, 105.5), ...polar(a, 133.4));
    if (i % 2 === 0 && strength > 0.32)
      crests += line(...polar(a, tip + 1.9), ...polar(a, tip + 2.25));
    if (i % 8 === 0)
      registration += line(
        ...polar(a, 145),
        ...polar(a, i % 32 ? 146.3 : 148.6),
      );
  }
  g.stroke(underprint, p.primary, 1.7, 0.087);
  g.stroke(bars, rim, 4.4, 0.085 + 0.025 * f.level);
  g.stroke(bars, rim, 2.25, 0.94);
  g.stroke(crests, p.highlight, 0.9, 0.75);
  g.stroke(registration, p.secondary, 0.64, 0.42);
}

export function halo(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  instrumentGround(g, p, f);
  const core: Point[] = [],
    veil: Point[] = [],
    inside: Point[] = [];
  let ribs = "";
  for (let i = 0; i < 156; i++) {
    const a = (TAU * i) / 156;
    const v = band(f, (1 - Math.cos(a)) * 0.5);
    const wave =
      5 * Math.sin(3 * a + 0.34 * t) +
      3 * Math.cos(5 * a - 0.26 * t) +
      (2 + v * 4) * Math.sin(8 * a + 0.31 * t);
    const fold = 0.5 + 0.5 * Math.cos(4 * a - 0.41 * t + 1.8 * Math.sin(2 * a));
    const r = 116 + wave + (7 + 10 * fold) * v + 3 * f.beat;
    const spread =
      4.1 + fold * (9 + 14 * f.mid) + (2 + 2 * v) * Math.cos(9 * a + 0.26 * t);
    const far = polar(a + 0.032 * Math.sin(3 * a + t * 0.17), r + spread);
    core.push(polar(a, r));
    veil.push(far);
    inside.push(polar(a, r - 2.4 - 2.5 * v));
    if (i % 2 === 0) ribs += line(...core[i]!, ...far);
  }
  const edge = trace(core, true);
  const colour = g.linear("interference", -139, -107, 128, 113, [
    [0, p.tertiary, 1],
    [0.31, p.secondary, 1],
    [0.5, p.highlight, 1],
    [0.66, p.primary, 1],
    [1, p.secondary, 1],
  ]);
  // Oppositely wound boundaries leave an open centre, and the real disc remains on top.
  g.fill(
    trace(veil, true) + trace([...core].reverse(), true),
    colour,
    0.19 + 0.1 * f.level,
  );
  g.stroke(edge, colour, 8, 0.055 + 0.06 * f.level);
  g.stroke(edge, colour, 3.8, 0.21);
  g.stroke(ribs, colour, 0.48, 0.22);
  g.stroke(trace(veil, true), colour, 0.66, 0.59);
  g.stroke(trace(inside, true), p.secondary, 0.53, 0.48);
  g.stroke(edge, p.primary, 2.6, 1);
  g.stroke(edge, mix(p.primary, p.highlight, 0.22), 0.84, 0.98);
}

type SpectrumStencil = {
  rows: string[][];
  reflections: string[][];
  upper: string;
};

/** Cache only the current live Android viewport. Gallery and desktop remain stateless. */
export function createSpectrumFaceCache() {
  let last: SpectrumStencil | undefined;
  let left: number, top: number, width: number, height: number;
  return (g: Drawing, build: () => SpectrumStencil) => {
    if (
      !last ||
      left !== g.left ||
      top !== g.top ||
      width !== g.width ||
      height !== g.height
    ) {
      ({ left, top, width, height } = g);
      last = build();
    }
    return last;
  };
}

// Quarter-octave LED display and held peak reference: https://github.com/hvianna/audioMotion-analyzer
export function spectrum(
  g: Drawing,
  f: VinylFrame,
  p: VinylPalette,
  cache?: ReturnType<typeof createSpectrumFaceCache>,
) {
  instrumentGround(g, p, f);
  const left = g.left + g.width * 0.038,
    right = g.left + g.width * 0.962;
  const pitch = (right - left) / 35,
    cell = Math.min(pitch * 0.72, 12);
  const baseline = Math.min(97, g.top + g.height * 0.82),
    rowStep = 5.8,
    rows = 20;
  // Extend the unlit face up to the stage margin independently of the meter's
  // range. Even a quiet recording gets the full-height field behind its LEDs.
  const faceTop = g.top + g.height * 0.045;
  const meterTop = baseline - rows * rowStep;
  const extension = Math.max(0, meterTop - faceTop);
  const extraRows = Math.min(56, Math.floor(extension / rowStep));
  const extraStep = Math.max(rowStep, extension / Math.max(1, extraRows));
  const cellWidth = num(cell);
  // Each closed subpath returns to the last LED's origin. Reuse the same
  // column for every frequency, including on tall portrait screens.
  const upperColumn = (
    "m0-" +
    num(extraStep) +
    "h" +
    cellWidth +
    "v3.55h-" +
    cellWidth +
    "z"
  ).repeat(extraRows);
  const xForColumn = (i: number) => left + pitch * (i + 0.5) - cell / 2;
  const led = (x: number, j: number) =>
    rect(x, baseline - (j + 1) * rowStep, cell, 3.55);
  const reflectedLed = (x: number, j: number) =>
    rect(x, baseline + 2.8 + j * 3.3, cell, 1.45);
  const fadedColumn = (x: number) =>
    extraRows ? "M" + xy(x, meterTop) + upperColumn : "";
  const stencil = cache?.(g, () => {
    const grid: SpectrumStencil = { rows: [], reflections: [], upper: "" };
    for (let i = 0; i < 35; i++) {
      const x = xForColumn(i);
      grid.upper += fadedColumn(x);
      grid.rows.push(Array.from({ length: rows }, (_, j) => led(x, j)));
      grid.reflections.push(
        Array.from({ length: 3 }, (_, j) => reflectedLed(x, j)),
      );
    }
    return grid;
  });
  const backlight = g.linear("unlit-leds", left, faceTop, left, baseline, [
    [0, mix(p.primary, p.secondary, 0.3), 0.1],
    [0.45, p.primary, 0.15],
    [1, p.primary, 0.076],
  ]);
  const peakFrame = f.peaks ? { ...f, bands: f.peaks } : f;
  const leds = ["", "", "", ""],
    inks = [p.secondary, p.primary, p.tertiary, p.highlight];
  let off = "",
    caps = "",
    ticks = "",
    reflection = "";
  for (let i = 0; i < 35; i++) {
    const frequency = (i * Math.LN2) / 4 / Math.log(16000 / 40);
    const v = band(f, frequency);
    const height = Math.round(Math.sqrt(v) * rows);
    const x = xForColumn(i);
    if (!stencil) off += fadedColumn(x);
    for (let j = 0; j < rows; j++) {
      const shape = stencil ? stencil.rows[i]![j]! : led(x, j);
      if (j < height) leds[Math.min(3, Math.floor(j / 5))] += shape;
      else off += shape;
      if (j < Math.min(3, height))
        reflection += stencil
          ? stencil.reflections[i]![j]!
          : reflectedLed(x, j);
    }
    const peak = Math.round(Math.sqrt(band(peakFrame, frequency)) * rows);
    if (peak > 0)
      caps += rect(x, baseline - (peak + 0.45) * rowStep, cell, 1.1);
    if (i % 4 === 0)
      ticks += line(x + cell / 2, baseline + 14, x + cell / 2, baseline + 16.9);
  }
  // Keep the extended rear LEDs in a stable native path. Only the live meter face is reparsed.
  if (stencil) g.fill(stencil.upper, backlight);
  g.fill(off, backlight);
  leds.forEach((d, i) => g.fill(d, inks[i]!, 0.88));
  g.fill(caps, p.highlight, 0.9);
  g.fill(reflection, p.secondary, 0.24);
  g.stroke(
    line(left, baseline + 13, right, baseline + 13),
    p.highlight,
    0.44,
    0.22,
  );
  g.stroke(ticks, p.highlight, 0.58, 0.48);
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function printScreen(
  g: Drawing,
  colour: string,
  cell: number,
  level: number,
  key: string,
) {
  let path = "";
  for (let i = 0; i < 16; i++) {
    if (BAYER[i]! >= level) continue;
    path += rect((i % 4) * cell, Math.floor(i / 4) * cell, cell, cell);
  }
  return g.texture(key, cell * 4, cell * 4, path, colour);
}

export function dither(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  g.wash(mix(p.background, p.primary, 0.105));
  // Size the threshold matrix in screen pixels. Its frequency stays fine on large
  // monitors and preview cards, while only ten vector silhouettes cross the RN bridge.
  const cell = g.pixel * 1.34,
    left = g.left - 12,
    right = g.left + g.width + 12;
  const phase = t * 0.14,
    width = right - left,
    height = g.height;
  const screen = [
    printScreen(g, p.primary, cell, 3, "shadow-screen"),
    printScreen(g, p.secondary, cell, 7, "colour-screen"),
    printScreen(g, p.tertiary, cell, 9, "edge-screen"),
    printScreen(g, p.highlight, cell, 6, "light-screen"),
  ];
  const weights = [1, 0.82, 0.67, 0.52, 0.37, 0.22, 0.11];
  for (let ribbon = 0; ribbon < 2; ribbon++) {
    const outlines: string[] = [];
    for (const w of weights) {
      let top = "",
        bottom = "";
      for (let i = 0; i <= 60; i++) {
        const u = i / 60,
          x = left + u * width;
        const axis =
          ribbon === 0
            ? g.top +
              height *
                (0.52 +
                  0.14 * Math.sin(u * 5.7 + phase) -
                  0.27 * u +
                  0.18 * Math.cos(u * 3.15 - 0.75))
            : g.top +
              height *
                (0.72 -
                  0.18 * Math.cos(u * 4.1 - 0.15 + phase * 0.51) +
                  0.08 * Math.sin(u * 9 + phase * 0.3));
        const focus =
          ribbon === 0
            ? 0.5 + 0.5 * Math.sin(u * 6.3 + phase * 0.97)
            : 0.5 + 0.5 * Math.cos(u * 5.9 - phase * 0.61);
        const spread =
          (ribbon === 0 ? 1 : 0.62) *
          Math.min(95, height * 0.205) *
          (0.36 + 0.69 * focus) *
          (1 + f.bass * 0.18);
        const crest =
          axis +
          (1 - w) * spread * (0.29 + 0.25 * Math.sin(u * 5.8 + phase + f.mid));
        const upper =
          crest - spread * w * (0.83 + 0.14 * Math.sin(u * 7.4 + f.mid));
        const lower = crest + spread * w;
        top += (i ? "L" : "M") + xy(x, upper);
        bottom = "L" + xy(x, lower) + bottom;
      }
      outlines.push(top + bottom + "z");
    }
    const inks =
      ribbon === 0
        ? [
            screen[0]!,
            mix(p.background, p.primary, 0.22),
            screen[1]!,
            mix(p.primary, p.shadow, 0.44),
            screen[2]!,
            mix(p.primary, p.secondary, 0.55),
            screen[3]!,
          ]
        : [
            screen[0]!,
            mix(p.background, p.secondary, 0.2),
            screen[1]!,
            mix(p.shadow, p.secondary, 0.5),
            screen[2]!,
            mix(p.secondary, p.tertiary, 0.36),
            screen[3]!,
          ];
    outlines.forEach((shape, i) =>
      g.fill(shape, inks[i]!, ribbon === 0 ? 0.91 : 0.55 + f.treble * 0.15),
    );
  }
}
