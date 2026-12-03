// SPDX-License-Identifier: AGPL-3.0-only
package com.audiobrowser.player;

import java.nio.ByteBuffer;
import java.util.Arrays;

/** Read-only analysis of the stereo PCM already passing through the Media3 audio sink. */
public final class VinylSpectrum {
    private static final int BANDS = 32;
    private static final int SIZE = 2048;
    private static final int HALF = SIZE / 2;
    private static final int HISTORY = 24;
    private static final int PCM_16 = 2, PCM_FLOAT = 4;
    private static volatile VinylSpectrum active;

    public static synchronized void setActive(boolean enabled) {
        if (enabled && active == null) active = new VinylSpectrum();
        if (!enabled) active = null;
    }

    public static void offer(ByteBuffer pcm, int sampleRate, int channels, int encoding) {
        VinylSpectrum spectrum = active;
        if (spectrum != null && sampleRate > 0 && channels > 0 && channels <= 32
                && (encoding == PCM_16 || encoding == PCM_FLOAT)) {
            spectrum.consume(pcm, sampleRate, channels, encoding);
        }
    }

    public static void reset() {
        VinylSpectrum spectrum = active;
        if (spectrum != null) spectrum.clear();
    }

    /** level, bass onset, followed by 32 logarithmic frequency bands. */
    public static float[] frame() {
        VinylSpectrum spectrum = active;
        return spectrum == null ? new float[BANDS + 2] : spectrum.read(System.nanoTime());
    }

    private final float[] left = new float[SIZE], right = new float[SIZE];
    private final double[] window = new double[SIZE], real = new double[SIZE], imag = new double[SIZE];
    private final double[] cosine = new double[HALF], sine = new double[HALF];
    private final int[] reversed = new int[SIZE], low = new int[BANDS], high = new int[BANDS];
    private final double[] powers = new double[HALF + 1];
    private final float[][] frames = new float[HISTORY][BANDS + 2];
    private final long[] times = new long[HISTORY];
    private int rate, stride, windowPosition, untilWindow, samplesInGroup, nextSlot;
    private int hop;
    private long hopNanos;
    private double groupL, groupR, bassAverage;

    private VinylSpectrum() {
        for (int i = 0; i < SIZE; i++) {
            window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (SIZE - 1));
            reversed[i] = Integer.reverse(i) >>> (32 - Integer.numberOfTrailingZeros(SIZE));
        }
        for (int i = 0; i < HALF; i++) {
            double angle = -2 * Math.PI * i / SIZE;
            cosine[i] = Math.cos(angle);
            sine[i] = Math.sin(angle);
        }
    }

    private synchronized void clear() {
        rate = 0;
        Arrays.fill(times, 0L);
    }

    private void configure(int sampleRate) {
        rate = sampleRate;
        stride = Math.max(1, (sampleRate + 47999) / 48000);
        double effectiveRate = (double) sampleRate / stride;
        hop = Math.max(HALF, (int) Math.round(effectiveRate / 25));
        hopNanos = Math.round(1_000_000_000.0 * hop / effectiveRate);
        // Round low-frequency boundaries onto the closest resolvable FFT bin.
        for (int b = 0; b < BANDS; b++) {
            double lowerHz = 40 * Math.pow(400.0, (double) b / BANDS);
            double upperHz = 40 * Math.pow(400.0, (double) (b + 1) / BANDS);
            low[b] = Math.max(1, (int) Math.round(lowerHz * SIZE / effectiveRate));
            high[b] = Math.min(HALF, Math.max(low[b], (int) Math.round(upperHz * SIZE / effectiveRate) - 1));
        }
        windowPosition = samplesInGroup = nextSlot = 0;
        untilWindow = SIZE;
        groupL = groupR = bassAverage = 0;
        Arrays.fill(times, 0L);
    }

    private synchronized void consume(ByteBuffer pcm, int sampleRate, int channels, int encoding) {
        if (rate != sampleRate) configure(sampleRate);
        int bytes = encoding == PCM_16 ? 2 : 4;
        int frameBytes = channels * bytes;
        for (int pos = pcm.position(); pos <= pcm.limit() - frameBytes; pos += frameBytes) {
            // Keep stereo channels separate so antiphase material retains its energy.
            float l = sample(pcm, pos, bytes);
            float r = channels == 1 ? l : sample(pcm, pos + bytes, bytes);
            // Include centre, LFE and surround channels in the analysis downmix.
            if (channels > 2) {
                for (int c = 2; c < channels; c++) {
                    float surround = sample(pcm, pos + c * bytes, bytes);
                    if ((c & 1) == 0) l += surround;
                    else r += surround;
                }
                l /= (channels + 1) / 2;
                r /= channels / 2;
            }
            groupL += l;
            groupR += r;
            if (++samplesInGroup < stride) continue;
            left[windowPosition] = (float) (groupL / stride);
            right[windowPosition] = (float) (groupR / stride);
            groupL = groupR = 0;
            samplesInGroup = 0;
            windowPosition = (windowPosition + 1) & (SIZE - 1);
            if (--untilWindow == 0) {
                analyse();
                untilWindow = hop;
            }
        }
    }

    private static float sample(ByteBuffer pcm, int pos, int bytes) {
        if (bytes == 2) return pcm.getShort(pos) / 32768f;
        float value = pcm.getFloat(pos);
        return Float.isFinite(value) ? Math.max(-1f, Math.min(1f, value)) : 0f;
    }

    private void analyse() {
        double energy = 0;
        for (int i = 0; i < SIZE; i++) {
            int source = (windowPosition + i) & (SIZE - 1);
            double l = left[source], r = right[source];
            energy += l*l + r*r;
            real[reversed[i]] = l * window[i];
            imag[reversed[i]] = r * window[i];
        }
        float[] frame = frames[nextSlot];
        // Digital silence has no release tail, and avoids a transform entirely.
        if (energy / (2 * SIZE) < 1e-10) {
            Arrays.fill(frame, 0);
            bassAverage = 0;
        } else {
            for (int span = 2; span <= SIZE; span *= 2) {
                int half = span / 2, step = SIZE / span;
                for (int block = 0; block < SIZE; block += span) {
                    for (int j = 0; j < half; j++) {
                        int a = block + j, b = a + half, k = j * step;
                        double tr = cosine[k]*real[b] - sine[k]*imag[b];
                        double ti = sine[k]*real[b] + cosine[k]*imag[b];
                        real[b] = real[a] - tr;
                        imag[b] = imag[a] - ti;
                        real[a] += tr;
                        imag[a] += ti;
                    }
                }
            }
            // Packing L+iR gives both real-channel spectra with one complex FFT.
            for (int k = 1; k <= HALF; k++) {
                int mirror = SIZE - k;
                powers[k] = (real[k]*real[k] + imag[k]*imag[k]
                        + real[mirror]*real[mirror] + imag[mirror]*imag[mirror]) * (4.0 / (SIZE*SIZE));
            }
            double bassPower = 0;
            for (int b = 0; b < BANDS; b++) {
                double peak = 0;
                for (int k = low[b]; k <= high[b]; k++) peak = Math.max(peak, powers[k]);
                frame[b + 2] = perceptualLevel(peak);
                if (b < 9) bassPower = Math.max(bassPower, peak);
            }
            frame[0] = perceptualLevel(energy / (2 * SIZE));
            double bassAmplitude = Math.sqrt(bassPower);
            frame[1] = (float) Math.max(0, Math.min(1, (bassAmplitude - bassAverage) * 3.5));
            bassAverage += (bassAmplitude - bassAverage) * (bassAmplitude > bassAverage ? 0.36 : 0.10);
        }
        // The decoder can queue several windows at once. Replay them in sample order.
        long now = System.nanoTime();
        long previous = times[(nextSlot + HISTORY - 1) % HISTORY];
        times[nextSlot] = previous == 0 ? now : Math.max(now, Math.min(now + 750_000_000L, previous + hopNanos));
        nextSlot = (nextSlot + 1) % HISTORY;
    }

    private static float perceptualLevel(double power) {
        if (power < 1e-7) return 0;
        return (float) Math.min(1, (10 * Math.log10(power) + 70) / 70);
    }

    private synchronized float[] read(long now) {
        for (int i = 1; i <= HISTORY; i++) {
            int slot = (nextSlot + HISTORY - i) % HISTORY;
            long age = now - times[slot];
            if (times[slot] != 0 && age >= 0 && age < 250_000_000L) return frames[slot].clone();
        }
        return new float[BANDS + 2];
    }
}
