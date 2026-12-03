// SPDX-License-Identifier: AGPL-3.0-only
/// <reference lib="dom" />
import { buildVinylScene } from "./index";
import { num } from "./geometry";
import type { VinylSceneOptions } from "./geometry";

const NS = "http://www.w3.org/2000/svg";
let nextId = 0;
const roots = new WeakMap<
  SVGSVGElement,
  { prefix: string; defs: SVGDefsElement; group: SVGGElement }
>();

function attr(node: Element, key: string, value: number | string) {
  const str = String(value);
  if (node.getAttribute(key) !== str) node.setAttribute(key, str);
}
function child(parent: Element, index: number, tag: string) {
  const node = parent.children.item(index);
  if (node?.localName === tag) return node;
  const fresh = parent.ownerDocument.createElementNS(NS, tag);
  if (node) parent.replaceChild(fresh, node);
  else parent.appendChild(fresh);
  return fresh;
}
function trim(parent: Element, count: number) {
  while (parent.childElementCount > count) parent.lastElementChild!.remove();
}

/** Reuse paths, gradients, and stops between audio frames. */
export function paintVinylScene(
  svg: SVGSVGElement,
  options: VinylSceneOptions,
) {
  let root = roots.get(svg);
  if (!root) {
    const doc = svg.ownerDocument;
    const defs = doc.createElementNS(NS, "defs"),
      group = doc.createElementNS(NS, "g");
    svg.replaceChildren(defs, group);
    group.setAttribute("stroke-linecap", "round");
    group.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("preserveAspectRatio", "none");
    root = { prefix: "nm-live-" + ++nextId, defs, group };
    roots.set(svg, root);
  }
  const scene = buildVinylScene(options, root.prefix);
  attr(svg, "viewBox", scene.viewBox);
  scene.gradients.forEach((g, i) => {
    const gradient = child(root.defs, i, g.kind + "Gradient");
    attr(gradient, "id", g.id);
    attr(gradient, "gradientUnits", "userSpaceOnUse");
    if (g.kind === "radial") {
      attr(gradient, "cx", num(g.x));
      attr(gradient, "cy", num(g.y));
      attr(gradient, "r", num(g.r));
    } else {
      attr(gradient, "x1", num(g.x));
      attr(gradient, "y1", num(g.y));
      attr(gradient, "x2", num(g.x2));
      attr(gradient, "y2", num(g.y2));
    }
    g.stops.forEach(([offset, color, opacity], j) => {
      const stop = child(gradient, j, "stop");
      attr(stop, "offset", offset);
      attr(stop, "stop-color", color);
      attr(stop, "stop-opacity", opacity);
    });
    trim(gradient, g.stops.length);
  });
  scene.textures.forEach((texture, i) => {
    const tile = child(root.defs, scene.gradients.length + i, "pattern");
    attr(tile, "id", texture.id);
    attr(tile, "patternUnits", "userSpaceOnUse");
    attr(tile, "width", texture.width);
    attr(tile, "height", texture.height);
    const dots = child(tile, 0, "path");
    attr(dots, "d", texture.path);
    attr(dots, "fill", texture.colour);
  });
  trim(root.defs, scene.gradients.length + scene.textures.length);
  scene.marks.forEach((p, i) => {
    const path = child(root.group, i, "path");
    attr(path, "d", p.d);
    attr(path, "fill", p.fill);
    attr(path, "stroke", p.stroke);
    attr(path, "stroke-width", p.strokeWidth);
    attr(path, "opacity", p.opacity);
  });
  trim(root.group, scene.marks.length);
}
