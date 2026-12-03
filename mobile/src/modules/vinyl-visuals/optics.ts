// SPDX-License-Identifier: AGPL-3.0-only
import type { VinylFrame } from "./catalog";
import { TAU, band, circle, line, mix, polar, trace, xy } from "./geometry";
import type { Drawing, Point } from "./geometry";
import type { VinylPalette } from "./palette";

// A small periodic Voronoi field supplies the basins. Build its topology once:
// neighbouring basins share their banks while the moving surface refracts them.
const basinPeriod = 6;
type Basin = { centre: Point; banks: Point[]; glint: number };
let waterTile: Basin[] | undefined;
function basinSeed(x: number, y: number): Point {
  const xx = ((x % basinPeriod) + basinPeriod) % basinPeriod;
  const yy = ((y % basinPeriod) + basinPeriod) % basinPeriod;
  const noise = (n: number) => {
    const a = Math.sin(n) * 43758.5453;
    return a - Math.floor(a);
  };
  return [
    x + 0.09 + 0.82 * noise(xx * 78.23 + yy * 12.71 + 3.9),
    y + 0.09 + 0.82 * noise(xx * 93.71 + yy * 33.02 + 6.4),
  ];
}
function buildWaterTile(): Basin[] {
  const basins: Basin[] = [];
  for (let row = 0; row < basinPeriod; row++) {
    for (let column = 0; column < basinPeriod; column++) {
      const [cx, cy] = basinSeed(column, row);
      let banks: Point[] = [
        [cx - 2, cy - 2],
        [cx + 2, cy - 2],
        [cx + 2, cy + 2],
        [cx - 2, cy + 2],
      ];
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) {
          if (x === 0 && y === 0) continue;
          const [sx, sy] = basinSeed(column + x, row + y);
          const nx = sx - cx,
            ny = sy - cy,
            mid = (sx * sx + sy * sy - cx * cx - cy * cy) / 2;
          const clipped: Point[] = [];
          for (let i = 0; i < banks.length; i++) {
            const a = banks[i]!,
              b = banks[(i + 1) % banks.length]!;
            const da = a[0] * nx + a[1] * ny - mid,
              db = b[0] * nx + b[1] * ny - mid;
            if (da <= 0) clipped.push(a);
            if (da < 0 !== db < 0) {
              const u = da / (da - db);
              clipped.push([
                a[0] + u * (b[0] - a[0]),
                a[1] + u * (b[1] - a[1]),
              ]);
            }
          }
          banks = clipped;
        }
      basins.push({
        centre: [cx, cy],
        banks,
        glint: Math.floor((cx * 7 + cy * 11) % banks.length),
      });
    }
  }
  return basins;
}

export function caustics(
  g: Drawing,
  f: VinylFrame,
  t: number,
  p: VinylPalette,
) {
  const { left, top, width, height } = g,
    right = left + width;
  g.wash(
    g.linear("pool", left, top + height, right, top, [
      [0, mix(p.background, p.primary, 0.13), 1],
      [0.46, mix(p.shadow, p.secondary, 0.25), 1],
      [1, mix(p.shadow, p.primary, 0.43), 1],
    ]),
  );
  g.glow(
    "waterlight",
    left + width * 0.77,
    top + height * 0.13,
    Math.max(width, height) * 0.53,
    p.tertiary,
    0.4 + 0.09 * f.mid,
  );
  const unit = Math.max(
    20,
    Math.min(width, height) * 0.158,
    width / 14,
    height / 17,
  );
  const tile = (waterTile ??= buildWaterTile());
  const xMin = Math.floor(left / unit) - 2,
    xMax = Math.ceil(right / unit) + 1;
  const yMin = Math.floor(top / unit) - 2,
    yMax = Math.ceil((top + height) / unit) + 1;
  const tubes = ["", "", ""],
    glints = ["", "", ""];
  const swell = 0.84 + 0.19 * f.bass;
  const xPhase = t * 0.23 + f.mid * 0.11,
    yPhase = -t * 0.16 + f.treble * 0.085;
  const refract = (x: number, y: number): Point => {
    const u = x + 0.2 * Math.cos(2.9 * y - 0.34 * x + xPhase);
    const v = y + 0.17 * Math.cos(2.12 * x - 2.84 * y + yPhase);
    return [
      unit *
        (u +
          swell *
            (0.23 * Math.sin(2.14 * v + xPhase) +
              0.14 * Math.sin(2.47 * u - 1.69 * v + yPhase))),
      unit *
        (v +
          swell *
            (0.23 * Math.sin(1.82 * u + 1.23 * v + yPhase) +
              0.12 * Math.cos(2.56 * u - 1.84 * v + xPhase))),
    ];
  };
  for (let row = yMin; row <= yMax; row++)
    for (let col = xMin; col <= xMax; col++) {
      const tx = ((col % basinPeriod) + basinPeriod) % basinPeriod,
        ty = ((row % basinPeriod) + basinPeriod) % basinPeriod;
      const basin = tile[ty * basinPeriod + tx]!,
        ox = col - tx,
        oy = row - ty;
      const cx = basin.centre[0] + ox,
        cy = basin.centre[1] + oy;
      // Adjacent ripples converge at different distances. Their lit sides
      // separate into paired ribbons in places and condense into one in others.
      const hot = 0.5 + 0.5 * Math.sin(cx * 2.17 + cy * 1.69 + t * 0.18);
      const tone =
        Math.abs((col * 7 + row * 3) % 9) < 2
          ? 0
          : Math.abs((col * 7 + row * 3) % 9) < 6
            ? 1
            : 2;
      const inward = 0.83 + 0.15 * hot;
      const nodes: Point[] = [];
      for (let k = 0; k < basin.banks.length; k++) {
        const a = basin.banks[k]!,
          b = basin.banks[(k + 1) % basin.banks.length]!;
        const ax = a[0] + ox,
          ay = a[1] + oy;
        const mx = (a[0] + b[0]) * 0.5 + ox,
          my = (a[1] + b[1]) * 0.5 + oy;
        nodes.push(refract(cx + (ax - cx) * inward, cy + (ay - cy) * inward));
        const bow =
          inward * (0.94 + 0.13 * Math.sin(mx * 4.04 - my * 3.2 + xPhase));
        nodes.push(refract(cx + (mx - cx) * bow, cy + (my - cy) * bow));
      }
      // Quadratic splines through the refracted banks give the concentrated
      // light a continuous tangent around each eddy, including at cusps.
      const start = (a: Point, b: Point): Point => [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
      ];
      if (
        nodes.every(([x]) => x < left - 2) ||
        nodes.every(([x]) => x > right + 2) ||
        nodes.every(([, y]) => y < top - 2) ||
        nodes.every(([, y]) => y > top + height + 2)
      )
        continue;
      let path = "M" + xy(...start(nodes[nodes.length - 1]!, nodes[0]!));
      const sheen = basin.glint * 2;
      for (let k = 0; k < nodes.length; k++) {
        const a = nodes[k]!,
          b = nodes[(k + 1) % nodes.length]!;
        const end = xy(...start(a, b));
        // Successive controls mirror each other across the exact midpoint.
        // T retains the rounded contour and only transmits one coordinate pair.
        path += k === 0 ? "Q" + xy(...a) + " " + end : "T" + end;
        if (k === sheen || k === sheen + 1) {
          const prev = nodes[(k + nodes.length - 1) % nodes.length]!;
          glints[tone] +=
            k === sheen
              ? "M" + xy(...start(prev, a)) + "Q" + xy(...a) + " " + end
              : "T" + end;
        }
      }
      tubes[tone] += path + "z";
    }
  const light = g.linear("reflected", left, top, right, top + height, [
    [0, p.secondary, 0.63],
    [0.27, p.highlight, 0.95],
    [0.48, p.primary, 0.81],
    [0.77, p.tertiary, 0.95],
    [1, p.highlight, 0.68],
  ]);
  const hair = Math.max(g.pixel * 0.52, unit * 0.021);
  tubes.forEach((d, i) => {
    g.stroke(d, p.primary, hair * (6.2 + i), 0.074 + 0.013 * i);
    g.stroke(d, light, hair * (1.1 + 0.43 * i), 0.3 + 0.18 * i);
    g.stroke(
      glints[i]!,
      light,
      hair * (1.22 + i * 0.32),
      0.37 + 0.09 * i + 0.1 * f.treble,
    );
  });
}

export function eclipse(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const light = -0.67 + 0.12 * Math.sin(t * 0.08);
  const [x, y] = polar(light, 104.2);
  const { left, top, width, height } = g;
  g.wash(
    g.linear("umbra", left, top, left + width, top + height, [
      [0, mix(p.shadow, p.secondary, 0.15), 1],
      [0.53, p.background, 1],
      [1, mix(p.background, p.primary, 0.14), 1],
    ]),
  );
  const span = Math.max(width, height);
  g.glow(
    "scattering",
    x + 8,
    y - 4,
    Math.max(164, span * 0.58),
    p.primary,
    0.39 + f.bass * 0.12,
  );
  g.glow("corona", x, y, 76 + 15 * f.bass, p.secondary, 0.69);
  const coronaRadius = Math.min(390, Math.max(214, span * 0.8));
  const corona = g.radial("streamers", 0, 0, coronaRadius, [
    [0, p.highlight, 0.95],
    [0.28, p.highlight, 0.89],
    [0.45, p.secondary, 0.6],
    [0.74, p.primary, 0.26],
    [1, p.primary, 0],
  ]);
  g.glow("atmosphere", 0, 0, 150 + 5 * f.bass, p.secondary, 0.49);
  // Streamers fold into long, tapered wisps. Their sections are individually
  // traced so the terminator can stay sharp inside a translucent solar corona.
  const streamers = [
    [-2.66, 0.46, 0.3],
    [-1.7, 0.5, 0.51],
    [-1.13, 0.29, 0.43],
    [-0.52, 0.54, 0.8],
    [0.08, 0.38, 0.98],
    [0.49, 0.34, 0.72],
    [1.11, 0.59, 0.47],
    [1.75, 0.37, 0.39],
    [2.51, 0.57, 0.32],
  ] as const;
  streamers.forEach(([bearing, spread, reach], i) => {
    const aim = light + bearing + 0.037 * Math.sin(t * 0.13 + i);
    const twist = 0.23 * Math.sin(bearing * 1.64 - 0.36);
    const d = (offset: number) => {
      const offsetRoot = offset * spread;
      const outer =
        114 +
        (coronaRadius - 100) * reach * (0.63 + 0.37 * Math.cos(2.4 * offset)) +
        f.mid * (6 + 8 * reach);
      const start = polar(aim + offsetRoot, 99);
      const near = polar(
        aim + offsetRoot * 1.05 + twist * 0.16,
        111 + (outer - 107) * 0.12,
      );
      const far = polar(
        aim + offsetRoot * 0.53 + twist * 0.56,
        104 + (outer - 100) * 0.63,
      );
      const end = polar(
        aim +
          twist +
          offset * 0.04 +
          0.025 * Math.sin(2 * i + offset + t * 0.1),
        outer,
      );
      return { start, near, far, end };
    };
    const a = d(-0.8),
      b = d(0.8);
    const curve = (s: ReturnType<typeof d>) =>
      "C" + xy(...s.near) + " " + xy(...s.far) + " " + xy(...s.end);
    g.fill(
      "M" +
        xy(...a.start) +
        curve(a) +
        "L" +
        xy(...b.end) +
        "C" +
        xy(...b.far) +
        " " +
        xy(...b.near) +
        " " +
        xy(...b.start) +
        "Z",
      corona,
      0.12 + reach * 0.1,
    );
    let wisps = "";
    for (let j = 0; j < 13; j++) {
      const offset = (j - 6) / 6 + 0.035 * Math.sin(j * 1.62 + i);
      const strand = d(offset);
      wisps += "M" + xy(...strand.start) + curve(strand);
    }
    g.stroke(wisps, corona, 0.69, 0.41 + reach * 0.26);
  });
  // A narrow variable-width crescent is revealed by the actual record above it.
  const outside: Point[] = [],
    inside: Point[] = [];
  for (let i = 0; i <= 64; i++) {
    const u = i / 64;
    const a = light + (u - 0.5) * 4.05;
    const edge = Math.sin(Math.PI * u) ** 1.7;
    outside.push(polar(a, 99.9 + (3.8 + 1.8 * f.level) * edge));
    inside.push(polar(a, 98.8));
  }
  g.fill(
    trace([...outside, ...inside.reverse()], true),
    mix(p.secondary, p.highlight, 0.7),
    0.98,
  );
  g.glow("diamond-halo", x, y, 29 + 8 * f.treble, p.highlight, 0.9);
  const length = 18 + f.treble * 12;
  const shard = (angle: number, long: number, width: number) =>
    trace(
      [
        [x + Math.cos(angle) * long, y + Math.sin(angle) * long],
        [x - Math.sin(angle) * width, y + Math.cos(angle) * width],
        [x - Math.cos(angle) * long, y - Math.sin(angle) * long],
        [x + Math.sin(angle) * width, y - Math.cos(angle) * width],
      ],
      true,
    );
  g.fill(
    shard(-0.13, length, 0.87) + shard(1.44, length * 0.58, 0.64),
    p.highlight,
  );
  g.fill(circle(x, y, 2.2 + 0.8 * f.treble), p.highlight);
}

const MOUNTAIN_PROFILE = [
  0.31, 0.44, 0.34, 0.43, 0.66, 0.61, 0.82, 1, 0.82, 0.76, 0.55, 0.58, 0.42,
  0.28, 0.39, 0.36, 0.51, 0.65, 0.56, 0.47, 0.55, 0.49, 0.37, 0.34, 0.48, 0.68,
  0.64, 0.76, 0.86, 0.78, 0.58, 0.64, 0.48, 0.4, 0.39, 0.26,
];
// Repeatable fine-scale relief attached to world coordinates, so the peaks
// translate independently across the frame like successive paper cut-outs.
function terrainHeight(i: number, layer: number) {
  const n = MOUNTAIN_PROFILE.length;
  const index = (((i + 9 * layer) % n) + n) % n;
  return (
    MOUNTAIN_PROFILE[index]! +
    0.048 * Math.sin(i * 1.74 + layer) +
    0.029 * Math.cos(i * 0.87 - 1.7 * layer)
  );
}

function skyGrain(g: Drawing, p: VinylPalette) {
  const s = g.pixel;
  const grains = [
    [1, 5],
    [10, 4],
    [19, 9],
    [3, 15],
    [14, 17],
    [21, 20],
    [8, 12],
  ];
  const d = grains.map(([x, y]) => circle(x! * s, y! * s, s * 0.48)).join("");
  g.wash(g.texture("paper-grain", 23 * s, 21 * s, d, p.highlight), 0.11);
}

export function parallax(
  g: Drawing,
  f: VinylFrame,
  t: number,
  p: VinylPalette,
) {
  const { left, top, width, height } = g,
    bottom = top + height + 2;
  const horizon = top + height * 0.59;
  g.wash(
    g.linear("sky", 0, top, 0, horizon + 15, [
      [0, mix(p.background, p.primary, 0.26), 1],
      [0.43, mix(p.shadow, p.tertiary, 0.48), 1],
      [0.8, mix(p.secondary, p.highlight, 0.49), 1],
      [1, mix(p.highlight, p.tertiary, 0.19), 1],
    ]),
  );
  g.glow(
    "haze",
    left + width * 0.75,
    horizon,
    Math.max(90, width * 0.51),
    p.highlight,
    0.27 + 0.09 * f.treble,
  );
  const colours = [
    mix(p.tertiary, p.highlight, 0.15),
    mix(p.secondary, p.shadow, 0.31),
    mix(p.primary, p.shadow, 0.62),
    mix(p.shadow, p.primary, 0.13),
  ];
  for (let layer = 0; layer < 4; layer++) {
    const pace = 0.037 + layer * 0.043;
    const shift = t * pace + layer * 3.8;
    const spacing = width / (36 - layer * 4);
    const base = top + height * (0.51 + layer * 0.125);
    const rise =
      Math.min(height * (0.18 + layer * 0.033), width * (0.24 + layer * 0.03)) *
      (1 + 0.08 * band(f, layer / 3));
    const horizonPoints: Point[] = [];
    const count = Math.ceil(width / spacing) + 4;
    const start = Math.floor(shift) - 1;
    for (let j = 0; j < count; j++) {
      const i = start + j;
      horizonPoints.push([
        left + (i - shift) * spacing,
        base - rise * terrainHeight(i, layer),
      ]);
    }
    const first = horizonPoints[0]!,
      last = horizonPoints[horizonPoints.length - 1]!;
    const shape = trace(
      [...horizonPoints, [last[0], bottom], [first[0], bottom]],
      true,
    );
    const paint = colours[layer]!;
    g.fill(
      shape,
      g.linear("ridge-" + layer, 0, base - rise, 0, base + rise * 0.75, [
        [0, paint, 1],
        [1, mix(paint, p.shadow, 0.54), 1],
      ]),
    );
    let facets = "";
    for (let j = 1; j < count - 1; j++) {
      const tip = horizonPoints[j]!,
        next = horizonPoints[j + 1]!;
      if (tip[1] >= horizonPoints[j - 1]![1] || tip[1] >= next[1]) continue;
      facets += trace(
        [
          tip,
          next,
          [tip[0] + spacing * 1.7, tip[1] + rise * 0.42],
          [tip[0] + spacing * 0.78, tip[1] + rise * 0.34],
          [tip[0] + spacing * 2.1, tip[1] + rise * 0.85],
          [tip[0] + spacing * 0.32, tip[1] + rise * 0.48],
        ],
        true,
      );
    }
    g.fill(facets, p.background, 0.12 + layer * 0.035);
    g.stroke(
      trace(horizonPoints),
      mix(paint, p.highlight, 0.4),
      Math.max(g.pixel * 0.5, 0.4),
      0.53 - layer * 0.075,
    );
  }
  // Sparse streaks high above the ridges sit in the still air.
  let cirrus = "";
  for (let i = 0; i < 9; i++) {
    const u = (i + 0.4) / 9;
    const sx = left + u * width + Math.sin(t * 0.043 + i) * 3;
    const sy = top + height * (0.17 + 0.11 * Math.sin(7.4 * u));
    cirrus +=
      "M" +
      xy(sx, sy) +
      "q" +
      xy(width * 0.024, -height * 0.004) +
      " " +
      xy(width * 0.056, -height * 0.014);
  }
  g.stroke(
    cirrus,
    p.highlight,
    Math.max(0.49, g.pixel * 0.64),
    0.17 + f.treble * 0.09,
  );
  skyGrain(g, p);
}

const ORBITS = [
  { major: 132, minor: 99, tilt: -0.43, phase: -0.93, speed: 0.09, moon: 3.8 },
  { major: 163, minor: 117, tilt: 0.53, phase: 1.14, speed: -0.057, moon: 6.5 },
  { major: 206, minor: 145, tilt: -0.41, phase: 0.08, speed: 0.043, moon: 9.1 },
  { major: 259, minor: 171, tilt: -0.31, phase: 2.8, speed: -0.028, moon: 4.1 },
] as const;

export function orrery(g: Drawing, f: VinylFrame, t: number, p: VinylPalette) {
  const { left, top, width, height } = g;
  g.wash(
    g.linear("chart", left, top, left + width, top + height, [
      [0, mix(p.shadow, p.primary, 0.19), 1],
      [0.59, p.background, 1],
      [1, mix(p.shadow, p.secondary, 0.15), 1],
    ]),
  );
  g.glow("dust", -41, -60, 183, p.tertiary, 0.13);
  const inks = [p.secondary, p.tertiary, p.primary, p.secondary];
  let stars = "",
    anchors = "";
  for (let i = 1; i < 55; i++) {
    const sx =
      left + width * ((i * 0.61803399 + Math.sin(i * 1.8) * 0.077 + 1) % 1);
    const sy =
      top + height * ((i * 0.41421356 + Math.cos(i * 1.1) * 0.093 + 1) % 1);
    const s = i % 9 === 0 ? 1.6 : 0.46;
    stars += circle(sx, sy, s);
    if (i % 13 === 0)
      anchors +=
        line(sx - 3.4, sy, sx + 3.4, sy) + line(sx, sy - 3.4, sx, sy + 3.4);
  }
  g.fill(stars, p.highlight, 0.38 + f.treble * 0.1);
  g.stroke(anchors, p.tertiary, 0.49, 0.52);
  ORBITS.forEach((orb, i) => {
    const b = orb.minor + 4 * f.bass;
    const tilt = orb.tilt + 0.045 * Math.sin(t * 0.09 + i) + 0.021 * f.mid;
    const cos = Math.cos(tilt),
      sin = Math.sin(tilt);
    const project = (angle: number, offset = 0): Point => {
      const x = Math.cos(angle) * (orb.major + offset),
        y = Math.sin(angle) * (b + offset);
      return [x * cos - y * sin, x * sin + y * cos];
    };
    const track: Point[] = [];
    let ticks = "";
    for (let k = 0; k < 80; k++) {
      const a = (k / 80) * TAU;
      track.push(project(a));
      if (i === 2 && k % 2 === 0)
        ticks += line(...project(a, 2.2), ...project(a, k % 10 ? 3.8 : 5.5));
    }
    const ink = inks[i]!;
    g.stroke(trace(track, true), ink, 0.75, i === 3 ? 0.34 : 0.54);
    if (ticks) g.stroke(ticks, p.tertiary, 0.62, 0.57);
    const phase = orb.phase + t * orb.speed;
    const [x, y] = project(phase);
    const tail: Point[] = [];
    for (let k = 0; k <= 17; k++)
      tail.push(
        project(phase - (1 - k / 17) * (orb.speed > 0 ? 1 : -1) * 0.74),
      );
    g.stroke(trace(tail), ink, 1.7, 0.6);
    g.stroke(line(0, 0, x, y), ink, 0.62, 0.27);
    const r = orb.moon * (1 + 0.12 * band(f, i / 3));
    g.glow("planet-glow" + i, x, y, r * 2.25, ink, 0.17 + 0.17 * f.level);
    g.fill(
      circle(x, y, r),
      g.radial("planet" + i, x - 0.29 * r, y - 0.35 * r, r * 1.44, [
        [0, p.highlight, 1],
        [0.31, mix(p.highlight, ink, 0.74), 1],
        [0.68, ink, 1],
        [0.91, p.shadow, 1],
        [1, p.background, 1],
      ]),
    );
    if (i === 2) {
      const ring: Point[] = [];
      for (let k = 0; k <= 32; k++) {
        const a = (k / 32) * Math.PI;
        const rx = r * 1.83 * Math.cos(a),
          ry = r * 0.43 * Math.sin(a);
        ring.push([x + rx * 0.93 + ry * 0.37, y - rx * 0.37 + ry * 0.93]);
      }
      g.stroke(trace(ring), p.tertiary, 1.12, 0.95);
    }
  });
}
