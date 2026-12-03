// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import java.util.LinkedHashSet;
import java.util.Set;

/** Selects a real browser for the Spotify account's authorization prompt. */
final class SpotifyLoginBrowser {
    private static final String SESSION = "android.support.customtabs.extra.SESSION";
    private static Intent tab(Uri url, String browserPackage) {
        Bundle options = new Bundle();
        options.putBinder(SESSION, null);
        return new Intent(Intent.ACTION_VIEW, url)
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .setPackage(browserPackage)
                .putExtras(options);
    }

    static Intent browserIntent(PackageManager manager, Uri url) {
        if (!"https".equals(url.getScheme()) || !"accounts.spotify.com".equals(url.getEncodedAuthority())
                || !"/authorize".equals(url.getEncodedPath())) throw new IllegalArgumentException("Invalid Spotify login URL.");
        // Resolve a generic web URL to restrict the browser picker to web browsers.
        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.invalid/"))
                .addCategory(Intent.CATEGORY_BROWSABLE);
        Set<String> browsers = new LinkedHashSet<>();
        int flags = PackageManager.MATCH_DEFAULT_ONLY | PackageManager.GET_RESOLVED_FILTER;
        for (ResolveInfo result : manager.queryIntentActivities(probe, flags)) {
            if (result.activityInfo != null && result.filter != null && result.filter.countDataAuthorities() == 0) {
                browsers.add(result.activityInfo.packageName);
            }
        }
        if (browsers.isEmpty()) throw new ActivityNotFoundException("Install a web browser to open Spotify.");
        ResolveInfo preferred = manager.resolveActivity(probe, PackageManager.MATCH_DEFAULT_ONLY);
        if (preferred != null && preferred.activityInfo != null && browsers.contains(preferred.activityInfo.packageName)) {
            return tab(url, preferred.activityInfo.packageName);
        }
        Intent[] choices = new Intent[browsers.size()];
        int i = 0;
        for (String browser : browsers) choices[i++] = tab(url, browser);
        if (choices.length == 1) return choices[0];
        // With no default, restrict the chooser to browsers so an installed Spotify client cannot take over.
        Intent[] more = new Intent[choices.length - 1];
        System.arraycopy(choices, 1, more, 0, more.length);
        return Intent.createChooser(choices[0], null).putExtra(Intent.EXTRA_INITIAL_INTENTS, more);
    }

}
