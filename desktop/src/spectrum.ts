// SPDX-License-Identifier: AGPL-3.0-only
import { vinylFrameFromBands } from "../../mobile/src/modules/vinyl-visuals/catalog";

// Use the same logarithmic range as Android, independent of the output device's sample rate.
export function spectrumReader(analyser: AnalyserNode, sampleRate: number) {
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const waveform = new Float32Array(analyser.fftSize);
  const bands = new Array<number>(32).fill(0);
  const upperHz = Math.min(16000, sampleRate / 2);
  const edges = Array.from({ length: bands.length + 1 }, (_, i) =>
    Math.min(bins.length, Math.round((40 * (upperHz / 40) ** (i / bands.length) * analyser.fftSize) / sampleRate)),
  );
  let bassAverage = 0;
  let beat = 0;
  return () => {
    analyser.getByteFrequencyData(bins);
    analyser.getFloatTimeDomainData(waveform);
    let power = 0;
    for (const sample of waveform) power += sample * sample;
    const level = Math.min(1, Math.sqrt(power / waveform.length) * 2.5);
    for (let i = 0; i < bands.length; i++) {
      const end = Math.max(edges[i] + 1, edges[i + 1]);
      let peak = 0;
      for (let j = edges[i]; j < end && j < bins.length; j++)
        peak = Math.max(peak, bins[j]);
      bands[i] = (peak / 255) ** 1.8;
    }
    const bass = (bands[2] + bands[4] + bands[6]) / 3;
    beat = Math.max(beat * 0.8, Math.min(1, Math.max(0, bass - bassAverage) * 2.7));
    bassAverage += (bass - bassAverage) * 0.13;
    return vinylFrameFromBands(bands, level, beat);
  };
}
