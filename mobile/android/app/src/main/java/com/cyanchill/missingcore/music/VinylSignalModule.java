// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;

import com.audiobrowser.player.VinylSpectrum;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.common.LifecycleState;

import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class VinylSignalModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    static final String NAME = "NothingVinylSignal";

    private static final int COVER_SIZE = 48;
    private final ExecutorService coverReader = Executors.newSingleThreadExecutor();
    private boolean requested;
    private boolean resumed;

    VinylSignalModule(ReactApplicationContext context) {
        super(context);
        resumed = context.getLifecycleState() == LifecycleState.RESUMED;
        context.addLifecycleEventListener(this);
    }

    @Override public synchronized void onHostResume() {
        resumed = true;
        VinylSpectrum.setActive(requested);
    }

    @Override public synchronized void onHostPause() {
        resumed = false;
        VinylSpectrum.setActive(false);
    }

    @Override public void onHostDestroy() { onHostPause(); }

    @Override public String getName() { return NAME; }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public synchronized boolean setActive(boolean active) {
        requested = active;
        VinylSpectrum.setActive(active && resumed);
        return active;
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public WritableArray frame() {
        WritableArray result = Arguments.createArray();
        for (float band : VinylSpectrum.frame()) result.pushDouble(band);
        return result;
    }

    /** The same 48x48 colour sample used by the desktop canvas. No pixel work runs on the player thread. */
    @ReactMethod
    public void sampleCover(String source, Promise promise) {
        coverReader.execute(() -> {
            try {
                int[] pixels = sampleCoverPixels(getReactApplicationContext(), Uri.parse(source));
                if (pixels == null) {
                    promise.resolve(null);
                    return;
                }
                WritableArray result = Arguments.createArray();
                for (int pixel : pixels) result.pushInt(pixel);
                promise.resolve(result);
            } catch (IOException | RuntimeException error) {
                promise.reject("cover_decode", error);
            }
        });
    }

    static int[] sampleCoverPixels(Context context, Uri uri) throws IOException {
        if (!"file".equals(uri.getScheme()) && !"content".equals(uri.getScheme())) return null;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        try (InputStream bytes = context.getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(bytes, null, options);
        }
        if (options.outWidth <= 0 || options.outHeight <= 0) return null;
        options.inJustDecodeBounds = false;
        options.inScaled = false;
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 3 * COVER_SIZE) {
            options.inSampleSize *= 2;
        }
        Bitmap decoded;
        try (InputStream bytes = context.getContentResolver().openInputStream(uri)) {
            decoded = BitmapFactory.decodeStream(bytes, null, options);
        }
        if (decoded == null) return null;
        try {
            Bitmap thumbnail = Bitmap.createScaledBitmap(decoded, COVER_SIZE, COVER_SIZE, true);
            try {
                int[] pixels = new int[COVER_SIZE * COVER_SIZE];
                thumbnail.getPixels(pixels, 0, COVER_SIZE, 0, 0, COVER_SIZE, COVER_SIZE);
                return pixels;
            } finally {
                if (thumbnail != decoded) thumbnail.recycle();
            }
        } finally {
            decoded.recycle();
        }
    }

    @Override public synchronized void invalidate() {
        coverReader.shutdownNow();
        getReactApplicationContext().removeLifecycleEventListener(this);
        requested = false;
        VinylSpectrum.setActive(false);
        super.invalidate();
    }
}
