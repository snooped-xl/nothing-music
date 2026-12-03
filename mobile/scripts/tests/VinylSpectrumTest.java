// SPDX-License-Identifier: AGPL-3.0-only
// Compile together with android/vinyl-spectrum/com/audiobrowser/player/VinylSpectrum.java.
// Run using java -ea VinylSpectrumTest.
import com.audiobrowser.player.VinylSpectrum;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

public final class VinylSpectrumTest {
    private static final float[] SILENCE = new float[34];

    private static float[] measure(int rate, int channels, int encoding, double hz, double gain) {
        VinylSpectrum.reset();
        int sampleBytes = encoding == 2 ? 2 : 4;
        int fftFrames = 2048 * Math.max(1, (rate + 47999) / 48000);
        ByteBuffer data = ByteBuffer.allocateDirect(4 + fftFrames * channels * sampleBytes).order(ByteOrder.nativeOrder());
        data.putInt(0x10203040);
        for (int i = 0; i < fftFrames; i++) {
            for (int c = 0; c < channels; c++) {
                double value = gain * Math.sin(i * 2 * Math.PI * hz / rate) * (c == 0 ? 1 : -1);
                if (channels > 2 && c != 2) value = 0; // centre-only surround mix
                if (encoding == 2) data.putShort((short) Math.round(value * 32767));
                else data.putFloat((float) value);
            }
        }
        data.flip();
        data.position(4);
        byte[] contents = new byte[data.remaining()];
        data.duplicate().get(contents);
        int oldLimit = data.limit();
        ByteBuffer input = data.asReadOnlyBuffer().order(ByteOrder.nativeOrder());
        VinylSpectrum.offer(input, rate, channels, encoding);
        assert input.position() == 4 && input.limit() == oldLimit;
        byte[] after = new byte[data.remaining()];
        data.duplicate().get(after);
        assert Arrays.equals(contents, after) : "analysis modified the sink buffer";
        float[] result = VinylSpectrum.frame();
        assert result.length == 34;
        for (float v : result) assert v >= 0f && v <= 1f;
        return result;
    }

    private static int peak(float[] frame) {
        int peak = 2;
        for (int i = 3; i < frame.length; i++) if (frame[i] > frame[peak]) peak = i;
        return peak - 2;
    }

    public static void main(String[] args) throws InterruptedException {
        VinylSpectrum.setActive(true);
        assert Arrays.equals(VinylSpectrum.frame(), SILENCE);
        float[] bass = measure(48000, 2, 2, 93.75, .85);
        float[] voice = measure(44100, 1, 4, 1000, .6);
        float[] top = measure(192000, 2, 4, 6500, .6);
        assert peak(bass) <= 6 && peak(voice) >= 16 && peak(top) >= 26;
        assert bass[0] > .7 && bass[1] > .4 : "antiphase bass was lost";
        assert measure(48000, 6, 4, 330, .6)[0] > .5 : "missing centre channel";
        assert voice[1] < .05 && top[1] < .05 : "treble falsely triggered bass onset";
        assert measure(48000, 2, 2, 93.75, .03)[0] < bass[0];
        assert Arrays.equals(measure(44100, 1, 4, 0, 0), SILENCE);
        assert Arrays.equals(measure(44100, 2, 4, 1200, Double.NaN), SILENCE);
        byte[] incomplete = new byte[3];
        VinylSpectrum.offer(ByteBuffer.wrap(incomplete), 48000, 2, 2);
        assert Arrays.equals(VinylSpectrum.frame(), SILENCE);
        measure(44100, 1, 4, 1000, .8);
        Thread.sleep(280);
        assert Arrays.equals(VinylSpectrum.frame(), SILENCE) : "stale frames after decoder stops";
        VinylSpectrum.setActive(false);
        assert Arrays.equals(measure(44100, 2, 2, 120, .9), SILENCE);
        System.out.println("Vinyl PCM spectrum passed: frequency, amplitude, silence, stale frames and passthrough.");
    }
}
