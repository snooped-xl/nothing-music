// SPDX-License-Identifier: AGPL-3.0-only
import { SILENT_VINYL_FRAME, VINYL_PREVIEW_FRAME } from "./catalog";
import { DEFAULT_VINYL_PALETTE } from "./palette";
import type { VinylPalette } from "./palette";
import { Drawing, circle, mix, num } from "./geometry";
import type { Gradient, VinylSceneOptions } from "./geometry";
import {
  createSpectrumFaceCache,
  drift,
  pulse,
  halo,
  spectrum,
  dither,
} from "./analysers";
import { aurora, prism, moire, afterglow } from "./landscapes";
import { caustics, eclipse, parallax, orrery } from "./optics";
import { riso, loom, tessera, ripple } from "./impressions";

export * from "./catalog";
export type { VinylSceneOptions, Mark, Gradient } from "./geometry";

// The gallery has its own miniature record. The live disc, its artwork, and gestures belong to the player.
function specimen(g: Drawing, p: VinylPalette) {
  g.fill(circle(0, 2.1, 100.4), "#040506", 0.6);
  g.fill(
    circle(0, 0, 100),
    g.linear("press", -75, -76, 72, 82, [
      [0, "#27262a", 1],
      [0.24, "#111214", 1],
      [0.52, "#242327", 1],
      [0.76, "#0d0e10", 1],
      [1, "#252429", 1],
    ]),
  );
  g.stroke(circle(0, 0, 99.5), "#a29d9f", 1.05, 0.52);
  let grooves = "";
  for (const r of [
    91.5, 88.6, 85.4, 78, 75.3, 68.4, 64, 60.7, 55.2, 50.6, 45.5,
  ])
    grooves += circle(0, 0, r);
  g.stroke(grooves, "#aaa2a3", 0.87, 0.15);
  g.fill(
    "M-86.7-43.9A97.2 97.2 0 0 1-40.3-88.5L-18-31.5A36.5 36.5 0 0 0-31.6-18.3z",
    "#b3a8ad",
    0.11,
  );
  g.fill(
    "M88 41.8A97.3 97.3 0 0 1 59.1 77.3L22.4 29.2A36.8 36.8 0 0 0 32.8 16.6z",
    "#d4c8d3",
    0.065,
  );
  const paper = p.primary,
    shade = mix(p.secondary, p.background, 0.61);
  g.fill(circle(0, 0, 35.4), shade);
  g.fill(circle(0, 0, 32.7), paper);
  // Curved solid ink motif made from a chord and repeating screen-printed curves.
  g.fill(
    "M-31.8 7.2Q-19-1.7-7.8 5.1T13.4 1.5T32.5-2.6A32.7 32.7 0 0 1-31.8 7.2Z",
    shade,
    0.87,
  );
  g.stroke(
    "M-29.8-8.2Q-19.7-16.6-9-11.2T13.5-11.7T27.7-14.2M-31.2-3.4Q-19.6-11.7-9.2-6.4T14-6.9T30.5-9.3",
    shade,
    1.1,
    0.63,
  );
  g.stroke(circle(0, 0, 12.2), shade, 0.8, 0.45);
  g.fill(circle(0, 0, 2.6), "#17171b");
}

export { createSpectrumFaceCache };

export function buildVinylScene(
  options: VinylSceneOptions,
  prefix = "vinyl",
  spectrumFace?: ReturnType<typeof createSpectrumFaceCache>,
) {
  const g = new Drawing(options, prefix.replace(/[^a-z0-9_-]/gi, ""));
  const { mode, preview = false } = options;
  const f =
    options.frame ?? (preview ? VINYL_PREVIEW_FRAME : SILENT_VINYL_FRAME);
  const t = Number.isFinite(options.time) ? options.time! : preview ? 3.1 : 0;
  const p = options.palette ?? DEFAULT_VINYL_PALETTE;
  switch (mode) {
    case "none":
      if (preview) g.wash("#141416");
      break;
    case "atmosphere":
      if (preview) {
        g.wash(p.background);
        g.glow("fabric", -112, -80, 252, p.primary, 0.76);
        g.glow("shadow", 135, 25, 185, p.secondary, 0.62);
      }
      break;
    case "drift":
      drift(g, f, t, p, preview);
      break;
    case "pulse":
      pulse(g, f, p);
      break;
    case "halo":
      halo(g, f, t, p);
      break;
    case "spectrum":
      spectrum(g, f, p, spectrumFace);
      break;
    case "dither":
      dither(g, f, t, p);
      break;
    case "aurora":
      aurora(g, f, t, p);
      break;
    case "orbits":
      prism(g, f, t, p);
      break;
    case "contours":
      moire(g, f, t, p);
      break;
    case "starlight":
      afterglow(g, f, t, p);
      break;
    case "caustics":
      caustics(g, f, t, p);
      break;
    case "eclipse":
      eclipse(g, f, t, p);
      break;
    case "parallax":
      parallax(g, f, t, p);
      break;
    case "orrery":
      orrery(g, f, t, p);
      break;
    case "riso":
      riso(g, f, t, p);
      break;
    case "loom":
      loom(g, f, t, p);
      break;
    case "tessera":
      tessera(g, f, t, p);
      break;
    case "ripple":
      ripple(g, f, t, p);
      break;
  }
  if (preview) specimen(g, p);
  return g;
}

function gradientSvg(g: Gradient) {
  const [tag, coordinates] =
    g.kind === "radial"
      ? [
          "radialGradient",
          'cx="' + num(g.x) + '" cy="' + num(g.y) + '" r="' + num(g.r) + '"',
        ]
      : [
          "linearGradient",
          'x1="' +
            num(g.x) +
            '" y1="' +
            num(g.y) +
            '" x2="' +
            num(g.x2) +
            '" y2="' +
            num(g.y2) +
            '"',
        ];
  return (
    "<" +
    tag +
    ' id="' +
    g.id +
    '" gradientUnits="userSpaceOnUse" ' +
    coordinates +
    ">" +
    g.stops
      .map(
        ([offset, color, opacity]) =>
          '<stop offset="' +
          offset +
          '" stop-color="' +
          color +
          '" stop-opacity="' +
          opacity +
          '"/>',
      )
      .join("") +
    "</" +
    tag +
    ">"
  );
}
let svgCounter = 0;
/** Self-contained still image (thumbnails, exported gallery and accessibility snapshots). */
export function vinylSceneSvg(options: VinylSceneOptions) {
  const g = buildVinylScene(options, "vinyl-still-" + ++svgCounter);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    num(Math.max(1, options.width)) +
    '" height="' +
    num(Math.max(1, options.height)) +
    '" viewBox="' +
    g.viewBox +
    '" preserveAspectRatio="none"><defs>' +
    g.gradients.map(gradientSvg).join("") +
    g.textures
      .map(
        ({ id, width, height, path, colour }) =>
          '<pattern id="' +
          id +
          '" patternUnits="userSpaceOnUse" width="' +
          width +
          '" height="' +
          height +
          '"><path d="' +
          path +
          '" fill="' +
          colour +
          '"/></pattern>',
      )
      .join("") +
    '</defs><g stroke-linecap="round" stroke-linejoin="round">' +
    g.marks
      .map(
        (p) =>
          '<path d="' +
          p.d +
          '" fill="' +
          p.fill +
          '" stroke="' +
          p.stroke +
          '" stroke-width="' +
          p.strokeWidth +
          '" opacity="' +
          p.opacity +
          '"/>',
      )
      .join("") +
    "</g></svg>"
  );
}
