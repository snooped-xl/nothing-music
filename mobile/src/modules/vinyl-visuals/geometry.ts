// SPDX-License-Identifier: AGPL-3.0-only
import type { VinylBackground, VinylFrame } from "./catalog";

import type { VinylPalette } from "./palette";

export interface VinylSceneOptions {
  mode: VinylBackground;
  width: number;
  height: number;
  /** Record centre and radius in the same pixel coordinates as the canvas. */
  cx: number;
  cy: number;
  radius: number;
  frame?: VinylFrame;
  /** Seconds of active animation. Freeze the clock for pause or reduced motion. */
  time?: number;
  palette?: VinylPalette;
  preview?: boolean;
}

export type Point = readonly [number, number];
export type Stop = readonly [number, string, number];
export type Gradient =
  | {
      id: string;
      kind: "radial";
      x: number;
      y: number;
      r: number;
      stops: Stop[];
    }
  | {
      id: string;
      kind: "linear";
      x: number;
      y: number;
      x2: number;
      y2: number;
      stops: Stop[];
    };

export interface Texture {
  id: string;
  width: number;
  height: number;
  path: string;
  colour: string;
}

export interface Mark {
  d: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  opacity: number;
}

export const TAU = Math.PI * 2;
export const clamp = (v: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, v));
// One tenth of a record unit is ~0.2px on a full-size player. Quantisation cuts bridge traffic.
export const num = (n: number) => String(Math.round(n * 10) / 10);
export const xy = (x: number, y: number) => num(x) + " " + num(y);
export function line(x1: number, y1: number, x2: number, y2: number): string {
  return "M" + xy(x1, y1) + "L" + xy(x2, y2);
}
export const polar = (angle: number, r: number): Point => [
  Math.cos(angle) * r,
  Math.sin(angle) * r,
];
export function circle(x: number, y: number, r: number): string {
  const rad = num(r),
    dia = num(r * 2);
  return (
    "M" +
    xy(x - r, y) +
    "a" +
    rad +
    " " +
    rad +
    " 0 1 0 " +
    dia +
    " 0a" +
    rad +
    " " +
    rad +
    " 0 1 0 -" +
    dia +
    " 0z"
  );
}
export function rect(
  x: number,
  y: number,
  width: number,
  height: number,
): string {
  return (
    "M" +
    xy(x, y) +
    "h" +
    num(width) +
    "v" +
    num(height) +
    "h-" +
    num(width) +
    "z"
  );
}
export function trace(points: Point[], close = false): string {
  return (
    points.map(([x, y], i) => (i === 0 ? "M" : "L") + xy(x, y)).join("") +
    (close ? "z" : "")
  );
}
export function band(frame: VinylFrame, fraction: number) {
  const last = frame.bands.length - 1;
  if (last < 0) return 0;
  const pos = clamp(fraction) * last;
  const i = Math.floor(pos),
    a = frame.bands[i] ?? 0,
    b = frame.bands[Math.min(last, i + 1)] ?? 0;
  return clamp(a + (b - a) * (pos - i));
}
export function mix(a: string, b: string, ratio: number): string {
  let out = "#";
  for (const i of [1, 3, 5]) {
    const start = parseInt(a.slice(i, i + 2), 16),
      end = parseInt(b.slice(i, i + 2), 16);
    out += Math.round(start + (end - start) * ratio)
      .toString(16)
      .padStart(2, "0");
  }
  return out;
}
export class Drawing {
  gradients: Gradient[] = [];
  textures: Texture[] = [];
  /** One logical screen pixel in record coordinates. */
  pixel: number;
  marks: Mark[] = [];
  left: number;
  top: number;
  width: number;
  height: number;
  viewBox: string;
  constructor(
    options: VinylSceneOptions,
    readonly prefix: string,
  ) {
    const scale = 100 / Math.max(1, options.radius);
    this.pixel = scale;
    this.left = -options.cx * scale;
    this.top = -options.cy * scale;
    this.width = Math.max(1, options.width) * scale;
    this.height = Math.max(1, options.height) * scale;
    this.viewBox = xy(this.left, this.top) + " " + xy(this.width, this.height);
  }
  fill(d: string, fill: string, opacity = 1) {
    this.marks.push({
      d,
      fill,
      stroke: "none",
      strokeWidth: 0,
      opacity: Number(clamp(opacity).toFixed(3)),
    });
  }
  stroke(d: string, stroke: string, strokeWidth: number, opacity = 1) {
    this.marks.push({
      d,
      stroke,
      fill: "none",
      strokeWidth,
      opacity: Number(clamp(opacity).toFixed(3)),
    });
  }
  radial(key: string, x: number, y: number, r: number, stops: Stop[]) {
    const id = this.prefix + "-" + key;
    this.gradients.push({ kind: "radial", id, x, y, r, stops });
    return "url(#" + id + ")";
  }
  linear(
    key: string,
    x: number,
    y: number,
    x2: number,
    y2: number,
    stops: Stop[],
  ) {
    const id = this.prefix + "-" + key;
    this.gradients.push({ kind: "linear", id, x, y, x2, y2, stops });
    return "url(#" + id + ")";
  }
  texture(
    key: string,
    width: number,
    height: number,
    path: string,
    colour: string,
  ) {
    const id = this.prefix + "-" + key;
    this.textures.push({ id, width, height, path, colour });
    return "url(#" + id + ")";
  }
  wash(paint: string, opacity = 1) {
    this.fill(
      rect(this.left - 1, this.top - 1, this.width + 2, this.height + 2),
      paint,
      opacity,
    );
  }
  glow(
    key: string,
    x: number,
    y: number,
    r: number,
    color: string,
    strength: number,
  ) {
    this.fill(
      circle(x, y, r),
      this.radial(key, x, y, r, [
        [0, color, 0.96],
        [0.43, color, 0.61],
        [0.78, color, 0.19],
        [1, color, 0],
      ]),
      strength,
    );
  }
}
