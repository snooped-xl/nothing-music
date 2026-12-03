// SPDX-License-Identifier: AGPL-3.0-only
import { SoundTouchNode } from "@soundtouchjs/audio-worklet";
import { spectrumReader } from "./spectrum";
export const frequencies = [60, 230, 910, 3600, 14000];
export const presets: Record<string, number[]> = {
  Normal: [3, 2, 0, 2, 3],
  Classical: [5, 3, -2, 4, 4],
  Dance: [6, 0, 2, 4, 1],
  Flat: [0, 0, 0, 0, 0],
  Folk: [3, 0, 0, 2, -1],
  "Heavy Metal": [4, 1, 9, 3, 0],
  "Hip Hop": [5, 3, 0, 1, 3],
  Jazz: [4, 2, -2, 2, 5],
  Pop: [-1, 2, 5, 1, -2],
  Rock: [5, 3, -1, 3, 5],
};
export type Effects = {
  enabled: boolean;
  preset: string;
  bands: number[];
  pitch: number;
  speed: number;
  replay: boolean;
  tagged: number;
  untagged: number;
};
export const defaultEffects: Effects = {
  enabled: false,
  preset: "Flat",
  bands: [0, 0, 0, 0, 0],
  pitch: 1,
  speed: 1,
  replay: false,
  tagged: 0,
  untagged: 0,
};
export class AudioEffects {
  private context?: AudioContext;
  private source?: MediaElementAudioSourceNode;
  private filters: BiquadFilterNode[] = [];
  private headroom?: GainNode;
  private pitch?: SoundTouchNode;
  private registering?: Promise<void>;
  private revision = 0;
  private route = "";

  private output?: AudioNode;
  private analyser?: AnalyserNode;
  constructor(private element: HTMLAudioElement) {}

  private ensureContext() {
    if (this.context) return this.context;
    const ctx = new AudioContext();
    try {
      const headroom = ctx.createGain();
      const filters = frequencies.map((hz) => {
        const f = ctx.createBiquadFilter();
        f.type = "peaking";
        f.frequency.value = hz;
        f.Q.value = 0.9;
        return f;
      });
      const source = ctx.createMediaElementSource(this.element);
      source.connect(ctx.destination);
      this.context = ctx;
      this.source = this.output = source;
      this.headroom = headroom;
      this.filters = filters;
      this.route = "false/false/false";
      return ctx;
    } catch (error) {
      void ctx.close().catch(() => {});
      throw error;
    }
  }

  openSpectrum() {
    const ctx = this.ensureContext();
    if (this.analyser) this.output!.disconnect(this.analyser);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.65;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -20;
    this.output!.connect(analyser);
    this.analyser = analyser;
    this.wake();
    return {
      read: spectrumReader(analyser, ctx.sampleRate),
      close: () => {
        if (this.analyser !== analyser) return;
        this.output?.disconnect(analyser);
        this.analyser = undefined;
      },
    };
  }
  async apply(
    settings: Effects,
    tagGain: number | null = null,
    peak: number | null = null,
  ) {
    const revision = ++this.revision;
    this.element.playbackRate = settings.speed;
    if (
      !this.context &&
      !settings.enabled &&
      !settings.replay &&
      settings.pitch === 1
    )
      return;
    const ctx = this.ensureContext();
    if (!this.element.paused) await ctx.resume();
    if (settings.pitch !== 1 && !this.pitch) {
      this.registering ??= SoundTouchNode.register(
        ctx,
        new URL("pitch-processor.js", location.href).href,
      ).catch((err) => {
        this.registering = undefined;
        throw err;
      });
      await this.registering;
      if (revision !== this.revision) return;
      this.pitch = new SoundTouchNode({ context: ctx });
    }
    if (revision !== this.revision) return;
    const pitched = settings.pitch !== 1;
    this.element.preservesPitch = !pitched;
    if (pitched && this.pitch) {
      this.pitch.pitch.value = settings.pitch;
      this.pitch.playbackRate.value = settings.speed;
    }
    let gain = settings.replay
      ? tagGain === null
        ? settings.untagged
        : tagGain + settings.tagged
      : 0;
    if (settings.replay && peak && peak > 0)
      gain = Math.min(gain, -20 * Math.log10(peak));
    if (settings.enabled) {
      const bands =
        settings.preset === "Custom"
          ? settings.bands
          : (presets[settings.preset] ?? presets.Flat);
      this.filters.forEach((f, i) => {
        f.gain.setTargetAtTime(bands[i], ctx.currentTime, 0.015);
      });
      gain -= Math.max(0, ...bands);
    }
    this.headroom!.gain.setTargetAtTime(
      10 ** (gain / 20),
      ctx.currentTime,
      0.015,
    );
    const route = [pitched, settings.enabled, settings.replay].join("/");
    if (route !== this.route) {
      for (const node of [
        this.source,
        this.headroom,
        ...this.filters,
        this.pitch,
      ])
        node?.disconnect();
      let tail: AudioNode = this.source!;
      if (pitched && this.pitch) {
        tail.connect(this.pitch);
        tail = this.pitch;
      }
      if (settings.enabled || settings.replay) {
        tail.connect(this.headroom!);
        tail = this.headroom!;
      }
      if (settings.enabled)
        for (const f of this.filters) {
          tail.connect(f);
          tail = f;
        }
      tail.connect(ctx.destination);
      this.output = tail;
      if (this.analyser) tail.connect(this.analyser);
      this.route = route;
    }
  }
  dispose() {
    this.revision++;
    this.analyser = undefined;
    if (this.context && this.context.state !== "closed")
      void this.context.close().catch(() => {});
  }
  wake() {
    if (this.context?.state === "suspended")
      void this.context.resume().catch(() => {});
  }
}
