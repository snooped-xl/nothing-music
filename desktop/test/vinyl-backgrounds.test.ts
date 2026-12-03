// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import {
  buildVinylScene,
  createVinylPeakMeter,
  isReactiveBackground,
  SILENT_VINYL_FRAME,
  VINYL_BACKGROUNDS,
  vinylFrameFromBands,
} from "../../mobile/src/modules/vinyl-visuals";
import { spectrumReader } from "../src/spectrum";

test("the Vinyl gallery offers two still backgrounds and seventeen distinct responsive scenes", () => {
  const still = VINYL_BACKGROUNDS.filter(({ id }) => !isReactiveBackground(id));
  const reactive = VINYL_BACKGROUNDS.filter(({ id }) => isReactiveBackground(id));
  assert.deepEqual(still.map(({ id }) => id), ["none", "atmosphere"]);
  assert.equal(reactive.length, 17);
  assert.equal(new Set(VINYL_BACKGROUNDS.map(({ id }) => id)).size, VINYL_BACKGROUNDS.length);

  const music = vinylFrameFromBands(Array.from({ length: 32 }, (_, i) =>
    0.55 + 0.35 * Math.cos(i * 0.7)), 0.7, 0.8);
  for (const [width, height, radius] of [[360, 420, 120], [1024, 580, 180]]) {
    const canvas = { width, height, cx: width / 2, cy: height / 2, radius, time: 4 };
    const frames = new Set<string>();
    for (const { id: mode } of reactive) {
      const draw = (frame: typeof SILENT_VINYL_FRAME) => JSON.stringify(
        buildVinylScene({ ...canvas, mode, frame }, "test"),
      );
      const quiet = draw(SILENT_VINYL_FRAME);
      const playing = draw(music);
      assert.doesNotMatch(playing, /NaN|Infinity|undefined/, mode);
      assert.notEqual(quiet, playing, mode + " must respond to audio with the clock held still");
      frames.add(playing);
    }
    assert.equal(frames.size, reactive.length);
  }
});

test("the desktop analyser distinguishes silence and bass, midrange and treble tones", () => {
  for (const sampleRate of [44100, 48000]) {
    let tone = 0;
    const fftSize = 2048;
    const analyser = {
      fftSize,
      frequencyBinCount: fftSize / 2,
      getByteFrequencyData(target: Uint8Array) {
        target.fill(0);
        if (tone > 0) target[Math.round(tone * fftSize / sampleRate)] = 255;
      },
      getFloatTimeDomainData(target: Float32Array) {
        for (let i = 0; i < target.length; i++) {
          target[i] = 0.25 * Math.sin(2 * Math.PI * tone * i / sampleRate);
        }
      },
    };
    const read = spectrumReader(analyser as AnalyserNode, sampleRate);
    const silence = read();
    assert.equal(silence.level, 0);
    assert.ok(silence.bands.every((v) => v === 0));
    for (const [frequency, dominant] of [[75, "bass"], [900, "mid"], [7200, "treble"]] as const) {
      tone = frequency;
      const frame = read();
      assert.ok(frame.level > 0.3 && frame.level < 0.6);
      assert.ok(frame[dominant] > 0);
      for (const band of ["bass", "mid", "treble"] as const) {
        if (band !== dominant) assert.ok(frame[dominant] > frame[band]);
      }
    }
  }
});

test("Spectrum's unlit columns reach the stage margin even with a silent input", async () => {
  const layouts = [
    { width: 1210, height: 801, cx: 605, cy: 345, radius: 257 },
    { width: 1210, height: 801, cx: 315, cy: 402, radius: 225 },
    { width: 393, height: 796, cx: 197, cy: 254, radius: 140 },
    { width: 166, height: 87, cx: 83, cy: 44, radius: 26 },
  ];
  for (const layout of layouts) {
    const scene = buildVinylScene({ mode: "spectrum", ...layout, frame: SILENT_VINYL_FRAME });
    const face = scene.marks.find(({ fill }) => fill === "url(#vinyl-unlit-leds)");
    assert.ok(face);
    const { width, height } = layout;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${scene.viewBox}"><path fill="white" d="${face.d}"/></svg>`;
    const alpha = await sharp(Buffer.from(svg)).ensureAlpha().extractChannel("alpha").raw().toBuffer();
    const firstLitPixel = alpha.findIndex((value) => value > 100);
    assert.ok(firstLitPixel >= 0);
    const top = Math.floor(firstLitPixel / width);
    assert.ok(top >= height * 0.02 && top <= height * 0.07, `field starts at ${top} of ${height}px`);
  }
});

test("Spectrum holds a transient briefly, then its peak decays even during silence", () => {
  const meter = createVinylPeakMeter();
  const loud = vinylFrameFromBands([0.85, 0.4]);
  const quiet = vinylFrameFromBands([0, 0]);
  assert.deepEqual(meter.update(loud, 2).peaks, [0.85, 0.4]);
  assert.deepEqual(meter.update(quiet, 2.12).peaks, [0.85, 0.4]);
  const falling = meter.update(quiet, 2.8).peaks!;
  assert.ok(falling[0] > 0 && falling[0] < 0.85);
  assert.deepEqual(meter.update(quiet, 6).peaks, [0, 0]);
  meter.update(loud, 7);
  meter.reset();
  assert.deepEqual(meter.update(quiet, 0).peaks, [0, 0]);
});
