// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { test } from "node:test";

test("the visualiser taps the current output and leaves exactly one audible path through EQ changes", async () => {
  class Node {
    targets = new Set<Node>();
    gain = { setTargetAtTime() {} };
    frequency = { value: 0 };
    Q = { value: 1 };
    fftSize = 2048;
    get frequencyBinCount() { return this.fftSize / 2; }
    connect(target: Node) { this.targets.add(target); }
    disconnect(target?: Node) {
      if (target) assert.ok(this.targets.delete(target));
      else this.targets.clear();
    }
  }
  const source = new Node(), speaker = new Node();
  const filters: Node[] = [], analysers: Node[] = [];
  let sources = 0;
  class Context {
    destination = speaker;
    sampleRate = 48000;
    state = "running";
    currentTime = 0;
    createMediaElementSource() { sources++; return source; }
    createGain() { return new Node(); }
    createBiquadFilter() { const node = new Node(); filters.push(node); return node; }
    createAnalyser() { const node = new Node(); analysers.push(node); return node; }
    async resume() {}
    async close() {}
  }
  Object.assign(globalThis, { AudioContext: Context, AudioWorkletNode: class {} });
  const { AudioEffects, defaultEffects } = await import("../src/effects");
  const graph = new AudioEffects({ paused: false } as HTMLAudioElement);
  await graph.apply(defaultEffects);
  assert.equal(sources, 0);
  const meter = graph.openSpectrum();
  assert.deepEqual(source.targets, new Set([speaker, analysers[0]]));
  assert.equal(analysers[0].targets.size, 0);
  await graph.apply({ ...defaultEffects, enabled: true });
  assert.equal(source.targets.size, 1);
  assert.deepEqual(filters.at(-1)!.targets, new Set([speaker, analysers[0]]));
  meter.close();
  assert.deepEqual(filters.at(-1)!.targets, new Set([speaker]));
  const next = graph.openSpectrum();
  await graph.apply(defaultEffects);
  assert.deepEqual(source.targets, new Set([speaker, analysers[1]]));
  assert.equal(analysers[1].targets.size, 0);
  assert.equal(sources, 1);
  graph.dispose();
  next.close();
});
