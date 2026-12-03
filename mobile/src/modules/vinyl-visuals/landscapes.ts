// SPDX-License-Identifier: AGPL-3.0-only
import type { VinylFrame } from "./catalog";
import { band, line, mix, trace, xy } from "./geometry";
import type { Drawing, Point } from "./geometry";
import type { VinylPalette } from "./palette";

export function aurora(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g,
    right = left + width;
  g.wash(
    g.linear("night", left, top, right, top + height, [
      [0, mix(p.shadow, p.secondary, 0.22), 1],
      [0.55, p.background, 1],
      [1, mix(p.shadow, p.primary, 0.18), 1],
    ]),
  );
  const colours = [p.tertiary, p.secondary, p.primary];
  // Each hem has an upper, shadow-facing surface and a lower, brighter fold.
  for (let layer = 0; layer < 3; layer++) {
    const low: Point[] = [],
      shoulder: Point[] = [],
      high: Point[] = [];
    const axis = top + height * (0.42 + layer * 0.024);
    const fullness = Math.min(height * 0.27, 105) * (0.9 + f.mid * 0.25);
    for (let i = 0; i <= 88; i++) {
      const u = i / 88,
        x = left - 35 + (width + 70) * u;
      const a = u * 6.5 + layer * 0.35 + t * (0.073 + 0.013 * layer);
      const y =
        axis +
        Math.min(74, height * 0.13) *
          (Math.cos(a * 1.15) + 0.57 * Math.sin(2.25 * a + 0.7));
      const fan = 0.19 + 0.81 * (0.5 + 0.5 * Math.sin(a * 1.47 + 1));
      const h = fullness * (0.31 + 0.94 * fan) + f.bass * 8;
      const lean = Math.sin(a * 0.91 - 0.8) * h * 0.54;
      low.push([x, y]);
      shoulder.push([x + lean * 0.32, y - h * 0.24]);
      high.push([x + lean, y - h]);
    }
    const reversed = [...low].reverse();
    const back = g.linear(
      "silk" + layer,
      left,
      axis - fullness * 0.4,
      right,
      axis,
      [
        [0, colours[layer]!, 0.19],
        [0.17, colours[layer]!, 0.82],
        [0.38, p.shadow, 0.35],
        [0.55, colours[layer]!, 0.17],
        [0.77, p.secondary, 0.77],
        [1, colours[layer]!, 0.31],
      ],
    );
    const front = g.linear("hem" + layer, left, 0, right, 0, [
      [0, p.highlight, 0.17],
      [0.28, colours[layer]!, 0.94],
      [0.43, p.shadow, 0.34],
      [0.6, colours[layer]!, 0.52],
      [0.83, p.highlight, 0.67],
      [1, p.secondary, 0.3],
    ]);
    g.fill(trace([...high, ...reversed], true), back, 0.5 + layer * 0.07);
    g.fill(
      trace([...shoulder, ...reversed], true),
      front,
      0.48 + f.level * 0.24,
    );
    g.stroke(trace(low), front, 1 + layer * 0.25, 0.77);
    let pleats = "";
    for (let j = 2; j < low.length - 1; j += 3) {
      const [x, y] = low[j]!,
        [hx, hy] = high[j]!;
      pleats += line(x, y, x + (hx - x) * 0.64, y + (hy - y) * 0.64);
    }
    g.stroke(pleats, colours[layer]!, 0.52, 0.09 + 0.19 * f.treble);
  }
}

export function prism(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g,
    right = left + width;
  g.wash(
    g.linear("vellum", left, top, right, top + height, [
      [0, mix(p.background, p.secondary, 0.16), 1],
      [0.57, p.background, 1],
      [1, mix(p.shadow, p.tertiary, 0.17), 1],
    ]),
  );
  // Geometry of a glass wedge. The incident slit remains narrow until it meets the exit face.
  const sway = Math.sin(t * 0.11) * 5;
  const apex: Point = [16 + sway, -139 - f.bass * 4],
    foot: Point = [160 + sway, 85],
    heel: Point = [-156 + sway, 92];
  const bevel: Point = [apex[0] + 19, apex[1] + 11],
    rear: Point = [foot[0] + 18, foot[1] - 8];
  const entry: Point = [-81 + sway, -8],
    exit: Point = [91 + sway, -15];
  const face = g.linear("glass", heel[0], heel[1], apex[0] + 85, apex[1], [
    [0, p.secondary, 0.34],
    [0.34, p.primary, 0.12],
    [0.48, p.shadow, 0.73],
    [0.82, p.tertiary, 0.38],
    [1, p.highlight, 0.67],
  ]);
  g.fill(trace([apex, heel, foot], true), face);
  g.fill(
    trace([apex, bevel, rear, foot], true),
    g.linear("facet", apex[0], apex[1], foot[0], foot[1], [
      [0, p.highlight, 0.85],
      [0.19, p.secondary, 0.41],
      [0.53, p.shadow, 0.79],
      [0.76, p.primary, 0.47],
      [1, p.highlight, 0.33],
    ]),
  );
  g.fill(
    trace([heel, foot, rear, [heel[0] - 3, heel[1] - 5]], true),
    p.secondary,
    0.25,
  );
  const incoming: Point = [left - 30, entry[1] + (-left - 30) * 0.33];
  g.stroke(
    trace([incoming, entry, exit]),
    p.highlight,
    5,
    0.09 + f.level * 0.1,
  );
  g.stroke(trace([incoming, entry, exit]), p.highlight, 1.25, 0.84);
  const pigments = [p.tertiary, p.highlight, p.primary, p.secondary];
  const distance = Math.max(80, right - exit[0] + 30);
  const spread = 0.53 + f.bass * 0.24;
  const slices = 12;
  const slope = -0.37 + 0.021 * Math.sin(t * 0.18);
  for (let i = 0; i < slices; i++) {
    const u = i / (slices - 1);
    const stop = u * (pigments.length - 1);
    const first = Math.min(pigments.length - 2, Math.floor(stop));
    const pigment = mix(pigments[first]!, pigments[first + 1]!, stop - first);
    const tipY = exit[1] + (slope + (spread * i) / slices) * distance;
    const beam = trace(
      [
        [exit[0], exit[1] - 1.3 + i * 0.2],
        [right + 30, tipY],
        [right + 30, tipY + (distance * spread) / slices + 0.65],
        [exit[0], exit[1] + i * 0.2],
      ],
      true,
    );
    g.fill(
      beam,
      pigment,
      (0.37 + 0.26 * Math.sin(Math.PI * u)) * (0.87 + 0.13 * band(f, u)),
    );
    if (i === 0 || i === slices - 1 || i === 4)
      g.stroke(line(exit[0], exit[1], right + 30, tipY), pigment, 0.65, 0.45);
  }
  // A second, faint internal reflection crossing the polished exit facet.
  const notch: Point = [foot[0] - 28, foot[1] - 3];
  g.fill(
    trace([apex, [apex[0] + 9, apex[1] + 4], notch, heel], true),
    g.linear("internal", heel[0], 0, notch[0], 0, [
      [0, p.shadow, 0.03],
      [0.46, p.background, 0.05],
      [0.76, p.tertiary, 0.19],
      [0.86, p.highlight, 0.3],
      [1, p.primary, 0.06],
    ]),
  );
  g.stroke(trace([entry, notch, exit]), p.secondary, 0.65, 0.49);
  g.stroke(
    trace([heel, apex, bevel, rear, foot, heel]),
    p.secondary,
    0.7,
    0.67,
  );
  g.stroke(line(...apex, ...foot), p.highlight, 0.85, 0.7);
  g.glow(
    "refraction",
    exit[0] + 4,
    exit[1],
    27 + f.treble * 10,
    p.highlight,
    0.26 + f.level * 0.19,
  );
}

/** Two fine printed line plates. Their local spacing and angle, not flashing opacity, create the interference. */
export function moire(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  g.wash(
    g.linear("stock", left, top, left + width, top + height, [
      [0, mix(p.shadow, p.primary, 0.24), 1],
      [0.58, p.background, 1],
      [1, mix(p.shadow, p.secondary, 0.22), 1],
    ]),
  );
  const pitch = Math.max(3.7, g.pixel * 3.9, height / 82);
  const middle = top + height * 0.46;
  for (let plate = 0; plate < 2; plate++) {
    const x0 = left - 8,
      w = width + 16;
    const rows = Math.ceil(height / pitch) + 20;
    const layers = ["", "", "", "", ""];
    for (let row = 0; row <= rows; row++) {
      const baseline = top + (row - 10) * pitch;
      const v = (baseline - middle) / height;
      // A narrow band of closely registered ridges stays in focus; the margins
      // show the separated quiet individual plates against the same sleeve ink.
      const focus = Math.exp(-(((v - (plate ? 0.02 : -0.04)) / 0.22) ** 2));
      const tone = Math.max(0, Math.min(4, Math.floor(focus * 4.95)));
      const curve = (u: number) => {
        const envelope = Math.exp(-8 * (v + 0.12 * Math.cos(u * 4 - 0.4)) ** 2);
        const skew = (u - 0.5) * height * (plate === 0 ? 0.13 : -0.13);
        const a = 5.7 * u + v * 2.4 + 0.65 * plate + t * 0.085 + f.mid * 0.085;
        return (
          baseline +
          skew +
          Math.min(height * 0.28, 93) *
            envelope *
            (Math.sin(a) + 0.26 * Math.cos(2 * a - v + plate * 0.48)) *
            (0.7 + 0.11 * f.bass)
        );
      };
      const pieces = 7,
        step = w / pieces;
      let strand = "M" + xy(x0, curve(0));
      for (let j = 0; j < pieces; j++) {
        const next = (j + 1) / pieces;
        const end = curve(next);
        const m1 =
          (curve(next + 0.001) - curve(next - 0.001)) / (0.002 * pieces);
        if (j === 0) {
          const m0 = (curve(0.001) - curve(-0.001)) / (0.002 * pieces);
          strand += "C" + xy(x0 + step / 3, curve(0) + m0 / 3) + " ";
        } else strand += "S";
        strand +=
          xy(x0 + w * next - step / 3, end - m1 / 3) +
          " " +
          xy(x0 + w * next, end);
      }
      layers[tone] += strand;
    }
    const colour = g.linear(
      "ink" + plate,
      left,
      top,
      left + width,
      top + height * 0.32,
      [
        [0, plate ? p.primary : p.highlight, 0.47],
        [0.32, plate ? p.secondary : p.primary, 0.92],
        [0.62, plate ? p.tertiary : p.secondary, 0.75],
        [0.84, plate ? p.tertiary : p.highlight, 0.88],
        [1, plate ? p.primary : p.highlight, 0.49],
      ],
    );
    for (let i = 0; i < layers.length; i++) {
      g.stroke(
        layers[i]!,
        colour,
        pitch * (0.13 + i * 0.025),
        (0.08 + 0.15 * i) * (0.94 + 0.16 * f.level),
      );
    }
  }
}

export function afterglow(
  g: Drawing,
  f: VinylFrame,
  t: number,
  p: VinylPalette,
) {
  const { left, top, width, height } = g;
  g.wash(
    g.linear("exposure", left, top, left + width, top + height, [
      [0, p.background, 1],
      [0.58, mix(p.shadow, p.secondary, 0.13), 1],
      [1, p.background, 1],
    ]),
  );
  const phase = t * 0.09;
  const bend = 0.13 * Math.sin(phase) + f.bass * 0.055;
  const scale = Math.min(1.22, Math.max(0.82, height / 355));
  // Split a long exposure into filaments with different shutters. The anchored
  // cubic returns around the platter, then shoots off at an oblique angle.
  const x0 = left - 20,
    x1 = left + width + 30;
  for (let k = 0; k < 3; k++) {
    let traces = "",
      tips = "";
    const hues = [p.primary, p.secondary, p.tertiary];
    const fan = 1 + 0.24 * f.mid;
    const rise = height * (0.18 + k * 0.037);
    const curve = (offset: number, lean: number) =>
      "M" +
      xy(x0, 90 * scale + offset * fan) +
      "C" +
      xy(-142 + lean, 164 * scale + offset) +
      " " +
      xy(51 + lean, 172 * scale + offset * 1.4) +
      " " +
      xy(116 + lean, 80 * scale + offset) +
      "C" +
      xy(189 + lean, (-38 + offset) * scale) +
      " " +
      xy(56 + lean, (-171 + offset * 0.35) * scale) +
      " " +
      xy(-48 + lean, (-137 + offset * 0.45) * scale) +
      "C" +
      xy(-177 + lean, (-102 + offset * 0.74) * scale) +
      " " +
      xy(-145 + lean, (48 + offset * 1.3) * scale) +
      " " +
      xy(-36 + lean, 45 * scale + offset) +
      "C" +
      xy(48 + lean, 45 * scale + offset) +
      " " +
      xy(107 + lean, -37 * scale + offset) +
      " " +
      xy(157 + lean, -47 * scale + offset * 0.54) +
      "S" +
      xy(x1 - 33, top + rise + offset * 2.38) +
      " " +
      xy(x1, top + rise + offset * 2.41);
    const jitter = 4 * Math.sin(phase + k * 0.85);
    const offset = (k - 1) * 9.2 + 15 * bend + jitter;
    const shoulder = (k - 1) * 8.7 + 5 * Math.cos(phase - 0.4 * k);
    for (let j = 0; j < 14; j++) {
      const shift = Math.sin(j * 0.87 + k * 1.4) * 2.6 + (j - 6.5) * 1.05;
      traces += curve(offset + shift, shoulder + j * 0.48);
      if (j % 5 === 0)
        tips += curve(offset + shift + 0.48, shoulder + j * 0.48);
    }
    const light = g.linear("shutter" + k, left, 0, x1, 0, [
      [0, hues[k]!, 0.12],
      [0.13, hues[k]!, 0.79],
      [0.31, p.highlight, 0.73],
      [0.46, hues[k]!, 0.16],
      [0.66, hues[k]!, 0.84],
      [0.88, p.highlight, 0.42],
      [1, hues[k]!, 0.34],
    ]);
    const centre = curve(offset, shoulder);
    g.stroke(centre, light, 8 + 6 * f.level, 0.1);
    g.stroke(centre, light, 3, 0.27);
    g.stroke(traces, light, 0.68, 0.53 + band(f, k / 2) * 0.23);
    g.stroke(tips, light, 0.41, 0.9);
  }
}
