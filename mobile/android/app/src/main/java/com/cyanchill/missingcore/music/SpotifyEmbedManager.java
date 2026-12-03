// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;

/** Only Spotify's official player can be embedded. This WebView has no JavaScript-to-Android interface. */
public final class SpotifyEmbedManager extends SimpleViewManager<SpotifyEmbedManager.Embed> {
    static final String NAME = "NothingSpotifyEmbed";
    private static final String ORIGIN = "https://nothing-music.invalid/";
    @Override public String getName() { return NAME; }
    @Override protected Embed createViewInstance(ThemedReactContext context) { return new Embed(context); }
    @ReactProp(name="url") public void setUrl(Embed view, String url) { view.setTarget(canonical(url)); }
    @Override public void onDropViewInstance(Embed view) { view.release(); super.onDropViewInstance(view); }

    static String canonical(String raw) {
        if (raw == null) return null;
        try {
            URI uri = new URI(raw);
            String path = uri.getRawPath();
            if (!"https".equals(uri.getScheme()) || !"open.spotify.com".equalsIgnoreCase(uri.getHost())
                    || uri.getRawUserInfo() != null || uri.getPort() != -1 || path == null
                    || !path.matches("/embed/(artist|album|episode|playlist|show|track)/[A-Za-z0-9]{22}")) return null;
            return "https://open.spotify.com" + path;
        } catch (URISyntaxException invalid) { return null; }
    }

    static String document(String target) {
        return "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; frame-src https://open.spotify.com; style-src 'unsafe-inline'; base-uri 'none'\">"
                + "<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:transparent;overflow:hidden}iframe{display:block}</style>"
                + "</head><body><iframe title='Spotify player' src='" + target + "' allow='autoplay; encrypted-media; fullscreen; picture-in-picture' allowfullscreen></iframe></body></html>";
    }

    static final class Embed extends FrameLayout implements LifecycleEventListener {
        final ThemedReactContext react;
        WebView web;
        String target;
        boolean foreground = true, visible, loaded, released;

        @SuppressLint("SetJavaScriptEnabled")
        Embed(ThemedReactContext context) {
            super(context);
            react = context;
            context.addLifecycleEventListener(this);
            try {
                web = new WebView(context);
                web.setBackgroundColor(Color.TRANSPARENT);
                WebSettings settings = web.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setDomStorageEnabled(true);
                settings.setAllowFileAccess(false);
                settings.setAllowContentAccess(false);
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                settings.setMediaPlaybackRequiresUserGesture(true);
                settings.setJavaScriptCanOpenWindowsAutomatically(false);
                settings.setSupportMultipleWindows(false);
                web.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        // Never navigate the containing page. Only Spotify embeds may navigate inside its frame.
                        return req.isForMainFrame() || canonical(req.getUrl().toString()) == null;
                    }
                    @Override public void onReceivedSslError(WebView v, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                        handler.cancel();
                    }
                    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                        unavailable(); return true;
                    }
                });
                web.setWebChromeClient(new WebChromeClient() {
                    @Override public void onPermissionRequest(PermissionRequest request) {
                        Uri origin = request.getOrigin();
                        if (foreground && visible && "https".equals(origin.getScheme()) && "open.spotify.com".equals(origin.getHost())
                                && (origin.getPort() == -1 || origin.getPort() == 443)
                                && Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID)) {
                            request.grant(new String[]{PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID});
                        } else request.deny();
                    }
                });
                addView(web, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            } catch (RuntimeException missingProvider) { unavailable(); }
        }

        void setTarget(String value) {
            if (java.util.Objects.equals(target, value)) return;
            target = value;
            blank(); update();
        }
        private void update() {
            if (!released && foreground && visible && target != null && web != null && !loaded) {
                loaded = true; web.onResume();
                web.loadDataWithBaseURL(ORIGIN, document(target), "text/html", "UTF-8", null);
            }
        }
        private void blank() {
            if (web == null || !loaded) return;
            loaded = false;
            web.stopLoading(); web.loadUrl("about:blank"); web.onPause();
        }
        private void unavailable() {
            if (web != null) { removeView(web); web.destroy(); web = null; }
            if (released) return;
            TextView message = new TextView(getContext());
            message.setText("Update Android System WebView to open the Spotify player.");
            message.setTextColor(Color.LTGRAY); message.setGravity(Gravity.CENTER);
            addView(message, new LayoutParams(-1, -1));
        }
        @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); visible = true; update(); }
        @Override protected void onDetachedFromWindow() { visible = false; blank(); super.onDetachedFromWindow(); }
        @Override public void onHostPause() { foreground = false; blank(); }
        @Override public void onHostResume() { foreground = true; update(); }
        @Override public void onHostDestroy() { release(); }
        void release() {
            if (released) return;
            released = true; react.removeLifecycleEventListener(this);
            if (web != null) { web.stopLoading(); removeView(web); web.destroy(); web = null; }
        }
    }
}
