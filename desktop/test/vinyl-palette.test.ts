// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coverPaletteCache,
  DEFAULT_VINYL_PALETTE,
  vinylPaletteFromPixels,
} from "../../mobile/src/modules/vinyl-visuals/palette";

import { playbackTheme } from "../../mobile/src/modules/vinyl-visuals/playback-colours";
import { sleeveTransition } from "../../mobile/src/modules/vinyl-visuals/sleeve-transition";

function sample(stripes: [number, number, number, number, number][]) {
  return vinylPaletteFromPixels(
    stripes.flatMap(([r, g, b, a, count]) =>
      Array.from({ length: count }, () => [r, g, b, a]).flat(),
    ),
  );
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

test("artwork pigments survive a dark sleeve and all-transparent areas", () => {
  const stripes: [number, number, number, number, number][] = [
    [18, 18, 18, 255, 1800],
    [22, 156, 238, 255, 200],
    [224, 153, 61, 255, 120],
  ];
  const palette = sample(stripes);
  const [r, g, b] = rgb(palette.primary);
  assert.ok(b > g && g > r, "blue accent survives the dark area");
  const [red, green, blue] = rgb(palette.secondary);
  assert.ok(red > green && green > blue, "the second ink is warm");
  assert.deepEqual(sample([...stripes, [255, 0, 255, 0, 800]]), palette);
  assert.deepEqual(sample([[255, 0, 255, 0, 40]]), DEFAULT_VINYL_PALETTE);
});

test("nearby cover hues with a different lightness remain distinct", () => {
  const palette = sample([
    [185, 59, 34, 255, 900],
    [255, 199, 119, 255, 200],
  ]);
  const a = rgb(palette.primary);
  const b = rgb(palette.secondary);
  assert.ok(a[0] > a[1] && a[1] > a[2]);
  assert.ok(
    b[1] > a[1] + 30,
    "preserves the lighter peach rather than duplicating brick",
  );
});

test("black-and-white artwork keeps an achromatic range instead of using the missing-cover tint", () => {
  for (const n of [0, 65, 155, 255]) {
    const palette = sample([[n, n, n, 255, 32]]);
    for (const shade of Object.values(palette)) {
      const [r, g, b] = rgb(shade);
      assert.equal(r, g);
      assert.equal(g, b);
    }
    assert.ok(rgb(palette.highlight)[0] > rgb(palette.background)[0] + 150);
  }
});

test("cover cache shares in-flight requests, retries failures and bounds decoded cover history", async () => {
  const cache = coverPaletteCache();
  const palette = sample([[55, 172, 92, 255, 200]]);
  let decodes = 0;
  const decode = async () => {
    decodes++;
    return palette;
  };
  const [a, b] = await Promise.all([
    cache.read("a", decode),
    cache.read("a", decode),
  ]);
  assert.deepEqual(a, b);
  assert.equal(decodes, 1);
  assert.equal(cache.peek("a"), palette);
  assert.equal(
    await cache.read("b", async () => {
      throw Error("temporarily unavailable");
    }),
    undefined,
  );
  assert.equal(await cache.read("b", decode), palette);
  for (let i = 0; i < 70; i++) await cache.read("cover-" + i, decode);
  assert.equal(cache.peek("a"), undefined);
});

test("the app uses the sleeve on every playing surface and fades to neutral when paused", () => {
  const teal = sample([[22, 175, 158, 255, 100]]);
  const coral = sample([[239, 74, 50, 255, 100]]);
  const cool = playbackTheme(teal);
  const warm = playbackTheme(coral);
  for (const surface of ["background", "chrome", "layer", "panel", "accent"] as const) {
    assert.notEqual(cool[surface], warm[surface], surface);
  }
  const idle = playbackTheme();
  assert.equal(idle.background, "#000000");
  assert.equal(idle.chrome, idle.background);
  for (const colour of Object.values(idle)) {
    const [r, g, b] = rgb(colour);
    assert.equal(r, g);
    assert.equal(g, b);
  }
});

test("a second skip retargets every visible pigment without a colour jump", () => {
  const cool = sample([[32, 122, 240, 255, 200]]);
  const warm = sample([[245, 61, 38, 255, 200]]);
  const green = sample([[21, 186, 78, 255, 200]]);
  const transition = sleeveTransition(cool);
  transition.set(warm, 0, 500);
  const halfway = transition.sample(250);
  assert.notDeepEqual(halfway, cool);
  assert.notDeepEqual(halfway, warm);
  transition.set(green, 250, 500);
  assert.deepEqual(transition.sample(250), halfway);
  assert.notDeepEqual(transition.sample(470), halfway);
  assert.deepEqual(transition.sample(750), green);
  transition.set(cool, 800, 0);
  assert.deepEqual(transition.sample(800), cool);
});
