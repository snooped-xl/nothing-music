// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.BaseActivityEventListener;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.WritableMap;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Spotify public-client sign in. Pending codes survive Android recreating the app during browser consent. */
public final class SpotifyAuthModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    static final String NAME = "NothingSpotify";
    private static final String PENDING = "authorization", TOKENS = "session";
    private static final long MAX_AGE = 10 * 60 * 1000L;
    private final ReactApplicationContext context;
    private final SpotifyCredentials credentials;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final BaseActivityEventListener intents = new BaseActivityEventListener() {
        @Override public void onNewIntent(Intent intent) {
            Uri uri = intent.getData();
            if (isCallback(uri) && !worker.isShutdown()) worker.execute(() -> acceptSafely(uri));
        }
    };
    // The fields below belong to the single worker thread.
    private Promise waiting;
    private String delivered;
    private boolean leftForBrowser;

    SpotifyAuthModule(ReactApplicationContext context) {
        super(context);
        this.context = context;
        this.credentials = new SpotifyCredentials(context);
        context.addActivityEventListener(intents);
        context.addLifecycleEventListener(this);
    }

    @Override public String getName() { return NAME; }
    static String redirect(Context context) { return context.getPackageName().replace('_', '-') + ".spotify://oauth/callback"; }
    @ReactMethod public void redirectUri(Promise p) { p.resolve(redirect(context)); }
    private boolean isCallback(Uri uri) {
        return uri != null && (context.getPackageName().replace('_', '-') + ".spotify").equals(uri.getScheme())
                && "oauth".equals(uri.getEncodedAuthority()) && "/callback".equals(uri.getEncodedPath())
                && uri.getEncodedFragment() == null;
    }

    private interface Work { void run() throws Exception; }
    private void run(Promise promise, Work work) {
        worker.execute(() -> {
            try { work.run(); }
            catch (Exception error) { promise.reject("spotify_auth", "Could not complete the Spotify account operation.", error); }
        });
    }

    private JSONObject pending() throws Exception {
        String stored = credentials.read(PENDING);
        if (stored == null) return null;
        JSONObject record = new JSONObject(stored);
        long age = System.currentTimeMillis() - record.getLong("created");
        if (age >= 0 && age <= MAX_AGE) return record;
        credentials.write(PENDING, null);
        rejectWaiting("Spotify sign-in expired. Connect again.");
        return null;
    }

    private void rejectWaiting(String reason) {
        Promise existing = waiting;
        waiting = null;
        leftForBrowser = false;
        if (existing != null) existing.reject("spotify_cancelled", reason);
    }

    @ReactMethod public void authorize(String clientId, ReadableArray scopes, Promise result) {
        run(result, () -> {
            if (clientId == null || !clientId.matches("[A-Za-z0-9]{32}")) {
                result.reject("spotify_client", "Enter the public client ID from your Spotify app."); return;
            }
            Set<String> requested = new LinkedHashSet<>();
            for (int i = 0; i < scopes.size(); i++) {
                String scope = scopes.getString(i);
                if (scope == null || !scope.matches("[a-z][a-z0-9:-]*")) throw new IllegalArgumentException("Invalid Spotify scope.");
                requested.add(scope);
            }
            Activity activity = context.getCurrentActivity();
            if (activity == null) { result.reject("spotify_browser", "Open Nothing Music before connecting Spotify."); return; }
            String verifier = SpotifyCredentials.random(), state = SpotifyCredentials.random(), redirect = redirect(context);
            Uri url = new Uri.Builder().scheme("https").authority("accounts.spotify.com").path("/authorize")
                    .appendQueryParameter("client_id", clientId).appendQueryParameter("redirect_uri", redirect)
                    .appendQueryParameter("response_type", "code").appendQueryParameter("scope", android.text.TextUtils.join(" ", requested))
                    .appendQueryParameter("state", state).appendQueryParameter("code_challenge_method", "S256")
                    .appendQueryParameter("code_challenge", SpotifyCredentials.challenge(verifier)).build();
            Intent intent = SpotifyLoginBrowser.browserIntent(context.getPackageManager(), url);
            JSONObject record = new JSONObject().put("client", clientId).put("verifier", verifier)
                    .put("state", state).put("created", System.currentTimeMillis());
            credentials.write(PENDING, record.toString());
            rejectWaiting("A new Spotify sign-in was started.");
            delivered = null;
            waiting = result;
            try { activity.startActivity(intent); }
            catch (RuntimeException error) {
                waiting = null; credentials.write(PENDING, null); throw error;
            }
            main.postDelayed(() -> {
                if (!worker.isShutdown()) worker.execute(() -> {
                    if (waiting == result) rejectWaiting("Spotify sign-in expired. Connect again.");
                });
            }, MAX_AGE);
        });
    }

    private void acceptSafely(Uri uri) {
        try { accept(uri); }
        catch (Exception error) { rejectWaiting("Could not read the Spotify sign-in response."); }
    }

    private void accept(Uri uri) throws Exception {
        if (!isCallback(uri)) return;
        JSONObject record = pending();
        if (record == null || record.has("code") || uri.getQueryParameters("state").size() != 1) return;
        String supplied = uri.getQueryParameter("state");
        if (supplied == null || !MessageDigest.isEqual(record.getString("state").getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8))) return;
        if (uri.getQueryParameter("error") != null) {
            credentials.write(PENDING, null);
            rejectWaiting("Spotify sign-in was cancelled.");
            return;
        }
        String code = uri.getQueryParameter("code");
        if (uri.getQueryParameters("code").size() != 1 || code == null || code.isEmpty() || code.length() > 8192) return;
        record.put("code", code);
        credentials.write(PENDING, record.toString());
        if (waiting != null) {
            Promise result = waiting;
            waiting = null; leftForBrowser = false;
            result.resolve(receipt(record));
        }
    }

    private WritableMap receipt(JSONObject record) throws Exception {
        delivered = record.getString("state");
        WritableMap response = Arguments.createMap();
        response.putString("clientId", record.getString("client"));
        response.putString("code", record.getString("code"));
        response.putString("verifier", record.getString("verifier"));
        response.putString("redirectUri", redirect(context));
        return response;
    }

    @ReactMethod public void resume(Promise result) {
        run(result, () -> {
            Activity activity = context.getCurrentActivity();
            if (activity != null && activity.getIntent() != null) accept(activity.getIntent().getData());
            JSONObject record = pending();
            result.resolve(record == null || !record.has("code") || record.getString("state").equals(delivered)
                    ? null : receipt(record));
        });
    }

    @ReactMethod public void load(Promise result) { run(result, () -> result.resolve(credentials.read(TOKENS))); }
    @ReactMethod public void save(String value, Promise result) {
        run(result, () -> {
            credentials.write(TOKENS, value);
            if (value == null || delivered != null) credentials.write(PENDING, null);
            if (value == null) rejectWaiting("Spotify was disconnected.");
            result.resolve(null);
        });
    }
    @ReactMethod public void cancel(Promise result) {
        run(result, () -> {
            credentials.write(PENDING, null); delivered = null;
            rejectWaiting("Spotify sign-in was cancelled."); result.resolve(null);
        });
    }

    @Override public void onHostPause() {
        if (!worker.isShutdown()) worker.execute(() -> { if (waiting != null) leftForBrowser = true; });
    }
    @Override public void onHostResume() {
        main.postDelayed(() -> {
            if (worker.isShutdown()) return;
            worker.execute(() -> {
                Activity activity = context.getCurrentActivity();
                if (activity != null && activity.getIntent() != null) acceptSafely(activity.getIntent().getData());
                if (waiting != null && leftForBrowser && context.getLifecycleState() == com.facebook.react.common.LifecycleState.RESUMED) {
                    try { credentials.write(PENDING, null); } catch (Exception ignored) { }
                    rejectWaiting("Spotify sign-in was closed.");
                }
            });
        }, 900);
    }
    @Override public void onHostDestroy() {}
    @Override public void invalidate() {
        context.removeActivityEventListener(intents);
        context.removeLifecycleEventListener(this);
        worker.shutdown();
        super.invalidate();
    }

}
