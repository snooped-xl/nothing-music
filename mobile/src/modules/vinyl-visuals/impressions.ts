// SPDX-License-Identifier: AGPL-3.0-only
import type { VinylFrame } from "./catalog";
import { band, circle, clamp, mix, num, TAU, trace, xy } from "./geometry";
import type { Drawing, Point } from "./geometry";
import type { VinylPalette } from "./palette";

/** Offset printing plates: an ink sun, a broken roll and a separate dot screen. */
export function riso(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  const unit = Math.min(width, height);
  const right = left + width,
    bottom = top + height;
  const paper = mix(p.shadow, p.tertiary, 0.24);
  g.wash(
    g.linear("paper", left, top, right, bottom, [
      [0, paper, 1],
      [0.55, p.shadow, 1],
      [1, mix(p.shadow, p.secondary, 0.24), 1],
    ]),
  );
  const x = left + width * 0.75 + unit * 0.012 * Math.sin(t * 0.16);
  const y = top + height * 0.28;
  const radius = unit * (0.192 + 0.023 * f.bass);
  const slip = unit * (0.009 + 0.014 * f.mid);
  g.fill(circle(x + slip, y - slip * 0.5, radius), p.secondary, 0.87);
  g.fill(circle(x, y, radius), mix(p.tertiary, p.highlight, 0.32), 0.94);
  // The curved cap is an actual clip silhouette, not a square dot layer over the scene.
  const cap =
    "M" +
    xy(x - radius * 0.77, y - radius * 0.638) +
    "A" +
    xy(radius, radius) +
    " 0 0 1 " +
    xy(x + radius * 0.77, y + radius * 0.638) +
    "Z";
  const pitch = Math.max(g.pixel * 3.8, unit / 95);
  const dots = g.texture(
    "dot-screen",
    pitch,
    pitch,
    circle(pitch / 2, pitch / 2, pitch * 0.28),
    p.background,
  );
  g.fill(cap, dots, 0.88);

  // The wide partial annulus reads as a piece of cropped type. Four narrower
  // strokes and their shadows share the same centreline on the second plate.
  const bx = left + width * 0.34;
  const by =
    top + height * 0.73 + (Math.sin(t * 0.18) * 0.01 - f.bass * 0.017) * unit;
  const sweep = (r: number, dx = 0, dy = 0) => {
    const xx = bx + dx,
      yy = by + dy;
    return (
      "M" +
      xy(left - unit * 0.22, yy - r) +
      "L" +
      xy(xx, yy - r) +
      "A" +
      xy(r, r) +
      " 0 0 1 " +
      xy(xx + r, yy) +
      "L" +
      xy(xx + r, bottom + unit * 0.2)
    );
  };
  const r = unit * 0.38;
  const ink = mix(p.primary, p.background, 0.16);
  g.stroke(sweep(r, slip, slip * 0.7), p.secondary, unit * 0.13, 0.85);
  g.stroke(sweep(r), ink, unit * 0.13, 1);
  for (let j = 0; j < 4; j++) {
    const rr = r - unit * (0.098 + j * 0.027);
    g.stroke(
      sweep(rr),
      j === 3 ? p.tertiary : p.highlight,
      unit * 0.011,
      (0.6 + j * 0.055) * (0.86 + band(f, (j + 1) / 5) * 0.16),
    );
  }

  // A second plate crosses the page obliquely and prints over the corner of the sun.
  const point = (u: number, v: number): Point => [
    left + width * u,
    top + height * v,
  ];
  const banner = trace(
    [
      point(0.52, 1.06),
      point(1.06, 0.13 - f.treble * 0.025),
      point(1.08, 0.32),
      point(0.73, 1.06),
    ],
    true,
  );
  g.fill(banner, p.primary, 0.64);
  g.fill(banner, dots, 0.73);
}

type ClothFamily = "warp" | "weft";

export function loom(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  g.wash(
    g.linear("cloth", left, top, left + width, top + height, [
      [0, mix(p.shadow, p.secondary, 0.15), 1],
      [0.52, p.background, 1],
      [1, p.shadow, 1],
    ]),
  );
  const tension = 0.027 + f.bass * 0.022;
  // Both sets of threads are mapped through the same piece of cloth. As it
  // flexes, every alternating crossing stays registered on both ribbons.
  const weavePoint = (u: number, v: number): Point => [
    left +
      width *
        (0.48 +
          0.435 * u +
          0.235 * v +
          tension * Math.sin(2.1 * v + u * 0.55 + t * 0.13)),
    top +
      height *
        (0.48 -
          0.27 * u +
          0.41 * v +
          (0.03 + f.mid * 0.022) * Math.sin(2.9 * u - v * 0.5 - t * 0.09)),
  ];
  const warps = [-1.08, -0.53, 0.03, 0.6, 1.17];
  const wefts = [-0.95, -0.42, 0.1, 0.64, 1.17];
  const pigments = [p.primary, p.tertiary, p.secondary];
  const cloth = (
    family: ClothFamily,
    at: number,
    index: number,
    spans: Array<[number, number]>,
  ) => {
    const warp = family === "warp";
    const half = (warp ? 0.107 : 0.112) * (index % 3 === 1 ? 0.72 : 1);
    const colour = pigments[(index + (warp ? 0 : 1)) % 3]!;
    const point = (s: number, offset: number) =>
      warp ? weavePoint(at + offset, s) : weavePoint(s, at + offset);
    // Sampling short crossing pieces at the same granularity as a long thread
    // keeps the edge of an overpass within a fraction of a screen pixel.
    const edge = (a: number, b: number, off: number) => {
      const count = Math.max(2, Math.ceil((b - a) * 7));
      return Array.from({ length: count + 1 }, (_, i) =>
        point(a + ((b - a) * i) / count, off),
      );
    };
    let silk = "",
      contact = "",
      fibres = "",
      lip = "";
    for (const [a, b] of spans) {
      silk += trace(
        [...edge(a, b, -half), ...edge(a, b, half).reverse()],
        true,
      );
      contact += trace(
        [...edge(a, b, half), ...edge(a, b, half + 0.024).reverse()],
        true,
      );
      for (let j = 1; j < 6; j++) {
        const offset = -half + (j / 6) * half * 2;
        fibres += trace(edge(a, b, offset));
      }
      lip += trace(edge(a, b, -half * 0.84));
    }
    const start = point(-1.35, 0),
      end = point(1.35, 0);
    const pigment = g.linear(
      family + "-" + index + "-" + spans.length,
      ...start,
      ...end,
      [
        [0, mix(p.shadow, colour, 0.24), 1],
        [0.26, mix(colour, p.shadow, 0.15), 1],
        [0.53, mix(colour, p.shadow, 0.46), 1],
        [
          0.75,
          mix(colour, p.highlight, 0.17 + band(f, (index + 1) / 6) * 0.19),
          1,
        ],
        [1, mix(colour, p.shadow, 0.55), 1],
      ],
    );
    g.fill(contact, p.background, 0.51);
    g.fill(silk, pigment);
    g.stroke(fibres, p.background, Math.max(0.35, g.pixel * 0.5), 0.28);
    g.stroke(lip, p.highlight, Math.max(0.48, g.pixel * 0.6), 0.39);
  };
  warps.forEach((u, j) => cloth("warp", u, j, [[-1.95, 1.95]]));
  wefts.forEach((v, j) => cloth("weft", v, j, [[-2.05, 2.05]]));
  warps.forEach((u, j) => {
    const over: Array<[number, number]> = [];
    wefts.forEach((v, k) => {
      if ((j + k) % 2 === 0) over.push([v - 0.124, v + 0.124]);
    });
    cloth("warp", u, j, over);
  });
}

/** A leaded fan window. The glass stays in its frame while a shaft of light moves through it. */
export function tessera(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  g.wash(mix(p.background, p.shadow, 0.33));
  const originX = left + width * 0.42,
    originY = top + height * 1.16;
  const extent = Math.hypot(width * 0.6, height * 1.18) * 1.08;
  const wedge = Math.PI / 12;
  const radii = [0, 0.17, 0.29, 0.41, 0.51, 0.65, 0.79, 0.95, 1.13];
  const gem = (a: number, r: number): Point => [
    originX + extent * r * Math.sin(a),
    originY - extent * r * Math.cos(a),
  ];
  const palette = [
    p.secondary,
    p.primary,
    p.tertiary,
    mix(p.secondary, p.primary, 0.4),
    p.primary,
  ];
  const light = 0.23 * Math.sin(t * 0.15) - 0.1 + f.mid * 0.2;
  let seams = "",
    bevels = "";
  for (let ring = 0; ring < radii.length - 1; ring++) {
    const inner = radii[ring]!,
      outer = radii[ring + 1]!;
    for (let j = 0; j < 12; j++) {
      const a = (j - 6) * wedge;
      // Staggered V-joints are shared across each adjacent course of panes.
      const crownIn = inner + (ring % 2 ? 0.044 : 0.013);
      const crownOut = outer + (ring % 2 ? 0.013 : 0.044);
      const inner1 = gem(a, inner),
        inner2 = gem(a + wedge, inner);
      const outer1 = gem(a, outer),
        outer2 = gem(a + wedge, outer);
      const peak = gem(a + wedge * 0.5, crownOut);
      const heel = gem(a + wedge * 0.5, crownIn);
      if (
        Math.max(inner1[1], inner2[1], outer1[1], outer2[1], peak[1]) <
          top - 2 ||
        Math.min(inner1[0], outer1[0], peak[0]) > left + width + 2 ||
        Math.max(inner2[0], outer2[0], peak[0]) < left - 2
      )
        continue;
      const angle = a + wedge * 0.5;
      const lightAxis = Math.exp(-((angle - light + inner * 0.32) ** 2) / 0.23);
      const frequency = band(f, (j + 0.5) / 12);
      const glow = clamp(0.19 + lightAxis * 0.51 + frequency * 0.22);
      const colour = palette[(j + ring * 3) % palette.length]!;
      const pane = mix(p.shadow, colour, glow);
      const glint = mix(
        pane,
        p.highlight,
        0.07 + lightAxis * (0.12 + 0.24 * f.level),
      );
      // A diamond of intact glass bordered by two ground, polished shoulders.
      g.fill(trace([inner1, heel, inner2, outer2, peak, outer1], true), pane);
      g.fill(
        trace([outer1, peak, heel, inner1], true),
        glint,
        0.58 + frequency * 0.23,
      );
      if ((j + ring) % 3 === 1) {
        g.fill(
          trace([inner2, outer2, peak], true),
          colour,
          0.17 + 0.16 * f.treble,
        );
      }
      seams += trace([inner1, outer1, peak, outer2]);
      bevels += trace([outer1, peak]);
    }
  }
  g.stroke(seams, p.background, Math.max(1.28, g.pixel * 1.35), 0.9);
  g.stroke(bevels, p.highlight, Math.max(0.38, g.pixel * 0.45), 0.37);
}

/** Interference of two point sources. Wavefronts of constant sum-distance are
 * confocal ellipses. The path difference decides which part of each crest is lit. */
export function ripple(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  const right = left + width;
  g.wash(
    g.linear("basin", left, top, right, top + height, [
      [0, mix(p.shadow, p.primary, 0.13), 1],
      [0.5, p.background, 1],
      [1, mix(p.shadow, p.secondary, 0.19), 1],
    ]),
  );
  const x = left + width * 0.51;
  // The mobile sleeve can occupy the full width. Put the drivers just below
  // the record's lower quadrants so both splashes stay legible in portrait.
  const y =
    width < height
      ? Math.min(top + height * 0.78, Math.max(top + height * 0.47, 106))
      : top + height * 0.47;
  const short = Math.min(width, height);
  const focus = Math.min(width * 0.285, Math.max(width * 0.19, short * 0.36));
  const squash = 0.68;
  const tilt = -0.16 + 0.04 * Math.sin(t * 0.065);
  const ca = Math.cos(tilt),
    sa = Math.sin(tilt);
  const project = (u: number, v: number): Point => [
    x + ca * u - sa * v,
    y + sa * u + ca * v,
  ];
  const sourceA = project(-focus, 0),
    sourceB = project(focus, 0);
  g.glow("left-tap", ...sourceA, short * 0.49, p.primary, 0.11 + f.bass * 0.11);
  g.glow(
    "right-tap",
    ...sourceB,
    short * 0.46,
    p.secondary,
    0.12 + f.treble * 0.09,
  );
  const light = g.linear("water-light", ...sourceA, ...sourceB, [
    [0, p.primary, 1],
    [0.35, p.tertiary, 1],
    [0.61, p.highlight, 0.96],
    [1, p.secondary, 1],
  ]);
  const wavelength = Math.max(short * 0.16, width * 0.093);
  const k = TAU / wavelength;
  const march = t * 0.28 + f.bass * 0.2;
  const wave = Math.floor(march);
  const halfWave = wavelength / 2;
  const maxAxis = Math.hypot(width * 0.62, (height / squash) * 0.72);
  const paths = ["", "", "", ""];
  const samples = 112;
  for (let i = 0; i < Math.ceil((maxAxis - focus) / halfWave) + 1; i++) {
    const axis = focus + (i + march - wave) * halfWave;
    const minor = Math.sqrt(Math.max(0, axis * axis - focus * focus)) * squash;
    const sign = (i + wave) % 2 ? -1 : 1;
    const depth = (axis - focus) / short;
    const envelope = Math.min(1, 0.38 + depth * 3) * Math.exp(-depth * 0.82);
    let previous = project(axis, 0),
      lastClass = -1;
    for (let j = 1; j <= samples; j++) {
      const theta = (TAU * j) / samples;
      const delta = Math.cos(theta);
      const next = project(axis * delta, minor * Math.sin(theta));
      const crest =
        sign *
        Math.cos(k * focus * delta + 0.38 * f.mid + 0.12 * Math.sin(t * 0.16));
      const brightness = crest * envelope * (0.87 + 0.28 * f.level);
      const group =
        brightness < 0.09 ? -1 : Math.min(3, Math.floor(brightness * 4.5));
      if (group >= 0) {
        if (group !== lastClass) paths[group] += "M" + xy(...previous);
        paths[group] += "L" + xy(...next);
      }
      lastClass = group;
      previous = next;
    }
  }
  for (let i = 0; i < paths.length; i++) {
    if (!paths[i]) continue;
    const width = Math.max(g.pixel * 0.7, short * (0.002 + i * 0.0011));
    g.stroke(paths[i]!, light, width * 3.4, 0.03 + i * 0.025);
    g.stroke(paths[i]!, light, width, 0.21 + i * 0.18);
  }
  const crown = (
    point: Point,
    key: string,
    strength: number,
    colour: string,
  ) => {
    const [xx, yy] = point;
    const radius = short * (0.022 + strength * 0.022);
    const ry = radius * squash;
    const outline =
      "M" +
      xy(xx - radius, yy) +
      "a" +
      xy(radius, ry) +
      " 0 1 0 " +
      num(2 * radius) +
      " 0a" +
      xy(radius, ry) +
      " 0 1 0 -" +
      num(2 * radius) +
      " 0z";
    // Local ripples are stronger near each driver, before the fields overlap.
    // Highlights are tapered menisci, with the shadow on the unlit lip.
    const phase = (t * 0.24 + strength * 0.22) % 1;
    const glints = g.linear(
      key + "-reflex",
      xx - short * 0.16,
      yy + short * 0.08,
      xx + short * 0.14,
      yy - short * 0.1,
      [
        [0, colour, 0.1],
        [0.32, colour, 0.95],
        [0.66, p.highlight, 0.94],
        [1, colour, 0.11],
      ],
    );
    for (let j = 0; j < 4; j++) {
      const age = (j + phase) / 4;
      const rx = radius + age * short * 0.25,
        ry = rx * squash;
      const lift = short * (0.004 + strength * 0.005) * (1 - age);
      const lens =
        "M" +
        xy(xx - rx, yy) +
        "a" +
        xy(rx, ry) +
        " 0 0 0 " +
        xy(2 * rx, 0) +
        "A" +
        xy(rx, ry + lift * 2) +
        " 0 0 1 " +
        xy(xx - rx, yy) +
        "z";
      const opacity =
        0.86 * Math.sin((Math.PI * Math.min(1, age / 0.14)) / 2) * (1 - age);
      g.fill(lens, glints, opacity);
      g.stroke(
        "M" + xy(xx - rx, yy) + "a" + xy(rx, ry) + " 0 0 1 " + xy(2 * rx, 0),
        colour,
        Math.max(g.pixel * 0.62, short * 0.0022),
        opacity * 0.53,
      );
    }
    g.glow(key, xx, yy, radius * 1.9, colour, 0.4);
    g.stroke(outline, colour, Math.max(0.7, short * 0.0025), 0.77);
    g.fill(
      circle(xx, yy - ry * 0.6, Math.max(0.6, radius * 0.13)),
      p.highlight,
    );
  };
  crown(sourceA, "first", f.bass, p.primary);
  crown(sourceB, "second", f.treble, p.secondary);
}
