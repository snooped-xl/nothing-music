// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.MessageDigest;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The private AES key is generated in Android Keystore and never leaves it. */
final class SpotifyCredentials {
    private static final String KEY = "nothingmusic.spotify.aes.v1";
    private static final int BASE64URL = Base64.NO_WRAP | Base64.NO_PADDING | Base64.URL_SAFE;
    private static final SecureRandom ENTROPY = new SecureRandom();
    private final SharedPreferences prefs;

    SpotifyCredentials(Context context) {
        prefs = context.getSharedPreferences("spotify-session-v1", Context.MODE_PRIVATE);
    }

    static String random() {
        byte[] bytes = new byte[32];
        ENTROPY.nextBytes(bytes);
        return Base64.encodeToString(bytes, BASE64URL);
    }

    static String challenge(String verifier) throws Exception {
        return Base64.encodeToString(MessageDigest.getInstance("SHA-256")
                .digest(verifier.getBytes(StandardCharsets.US_ASCII)), BASE64URL);
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey existing = (SecretKey) store.getKey(KEY, null);
        if (existing != null) return existing;
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        maker.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return maker.generateKey();
    }

    synchronized String read(String slot) throws Exception {
        String data = prefs.getString(slot, null);
        if (data == null) return null;
        String[] fields = data.split("\\.", 2);
        if (fields.length != 2) throw new IOException("Invalid Spotify session record.");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(fields[0], BASE64URL)));
        cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(Base64.decode(fields[1], BASE64URL)), StandardCharsets.UTF_8);
    }

    synchronized void write(String slot, String value) throws Exception {
        SharedPreferences.Editor edit = prefs.edit();
        if (value == null) {
            edit.remove(slot);
        } else {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            cipher.updateAAD(slot.getBytes(StandardCharsets.UTF_8));
            byte[] result = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            edit.putString(slot, Base64.encodeToString(cipher.getIV(), BASE64URL) + "." + Base64.encodeToString(result, BASE64URL));
        }
        if (!edit.commit()) throw new IOException("Could not save the Spotify session.");
    }
}
