// SPDX-License-Identifier: AGPL-3.0-only
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { SpotifyTokens } from "../../mobile/src/modules/spotify/oauth";
import { DesktopSpotifyAuth, SpotifyVault } from "../src/spotify-auth";
import { listenForSpotify } from "../src/spotify-loopback";
import { spotifySdkResponse } from "../src/spotify-sdk-response";

const clientId = "0123456789abcdef0123456789abcdef";
const sample = (): SpotifyTokens => ({
  accessToken: "example-access",
  refreshToken: "example-refresh",
  expiresAt: Date.now() + 3600_000,
  scope: "streaming",
});
const keyring = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => "gnome_libsecret" as const,
  // Test double only: this lets us inspect which fields are ever handed to the OS vault.
  encryptString: (s: string) => Buffer.from(Buffer.from(s).toString("base64")),
  decryptString: (b: Buffer) => Buffer.from(b.toString(), "base64").toString(),
};

test("a loopback callback only consumes its own state, closes after approval, and never echoes the code", async () => {
  const controller = new AbortController();
  const listener = await listenForSpotify("own-state", controller.signal);
  assert.match(
    listener.redirect,
    /^http:\/\/127\.0\.0\.1:\d+\/spotify\/callback$/,
  );
  try {
    const wrong = await fetch(
      listener.redirect + "?state=wrong&code=secret-code",
    );
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.text()).includes("secret-code"), false);
    const right = await fetch(
      listener.redirect + "?state=own-state&code=secret-code",
    );
    assert.equal(right.status, 200);
    assert.equal(right.headers.get("cache-control"), "no-store");
    assert.equal((await right.text()).includes("secret-code"), false);
    assert.equal(await listener.result, "secret-code");
    await assert.rejects(fetch(listener.redirect));
  } finally {
    controller.abort();
  }
});

test("cancel, denial and expiry release the ephemeral listener", async () => {
  for (const mode of ["cancel", "deny", "expire"]) {
    const controller = new AbortController();
    const listener = await listenForSpotify(
      "consent",
      controller.signal,
      mode === "expire" ? 40 : 2000,
    );
    if (mode === "deny")
      await fetch(listener.redirect + "?state=consent&error=access_denied");
    if (mode === "cancel") controller.abort();
    await assert.rejects(listener.result, /cancelled|declined|timed out/);
    await assert.rejects(fetch(listener.redirect));
  }
});

test("external PKCE login, keyring restore, single-flight refresh, and disconnect during refresh", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nm-spotify-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const vault = new SpotifyVault(dir, keyring);
  let authorize!: URL,
    complete!: (tokens: SpotifyTokens) => void,
    calls = 0;
  const auth = new DesktopSpotifyAuth(
    vault,
    async (target) => {
      authorize = new URL(target);
      assert.equal(authorize.origin, "https://accounts.spotify.com");
      assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
      const callback = new URL(authorize.searchParams.get("redirect_uri")!);
      callback.searchParams.set("state", authorize.searchParams.get("state")!);
      callback.searchParams.set("code", "approval");
      await fetch(callback);
    },
    {
      async exchange(params) {
        assert.equal(params.code, "approval");
        assert.equal(
          createHash("sha256").update(params.verifier).digest("base64url"),
          authorize.searchParams.get("code_challenge"),
        );
        assert.equal(
          params.redirectUri,
          authorize.searchParams.get("redirect_uri"),
        );
        return sample();
      },
      async refresh() {
        calls++;
        return new Promise<SpotifyTokens>((done) => {
          complete = done;
        });
      },
    },
  );
  const logged = await auth.login(clientId);
  assert.deepEqual(logged, {
    clientId,
    authenticated: true,
    persistent: true,
    loggingIn: false,
  });
  assert.equal(await auth.token(), "example-access");
  assert.equal(statSync(vault.credentials).mode & 0o777, 0o600);
  assert.equal(
    keyring
      .decryptString(readFileSync(vault.credentials))
      .includes("example-access"),
    false,
  );
  const restored = vault.restore(clientId)!;
  assert.equal(restored.refreshToken, "example-refresh");
  assert.equal(restored.accessToken, "");
  const one = auth.token(true),
    two = auth.token(true);
  assert.equal(calls, 1);
  complete({
    ...sample(),
    accessToken: "rotated",
    refreshToken: "rotated-refresh",
  });
  assert.deepEqual(await Promise.all([one, two]), ["rotated", "rotated"]);
  const pending = auth.token(true);
  auth.disconnect();
  complete(sample());
  await assert.rejects(pending, /account changed/);
  assert.equal(auth.session().authenticated, false);
  assert.equal(existsSync(vault.credentials), false);
  await assert.rejects(auth.token(), /Sign in/);
});

test("Linux fallback keystore cannot persist tokens", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nm-spotify-memory-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vault = new SpotifyVault(dir, {
    ...keyring,
    getSelectedStorageBackend: () => "basic_text",
  });
  assert.equal(vault.save(clientId, sample()), false);
  assert.equal(existsSync(vault.credentials), false);
});

test("SDK token response accepts only the dedicated same-origin frame and sends no cached or cross-origin response", async () => {
  const url = "music-app://spotify-player/token",
    origin = "music-app://spotify-player";
  let calls = 0;
  const read = (init: RequestInit) =>
    spotifySdkResponse(
      new Request(url, init),
      async () => new Response("unused"),
      async () => {
        calls++;
        return "short-lived";
      },
    );
  for (const from of ["music-app://player", "https://example.org", "null"]) {
    assert.equal(
      (
        await read({
          method: "POST",
          headers: { origin: from, "X-Nothing-Playback": "1" },
        })
      ).status,
      403,
    );
  }
  assert.equal((await read({ method: "OPTIONS" })).status, 404);
  assert.equal(
    (await read({ method: "POST", headers: { origin } })).status,
    403,
  );
  assert.equal(calls, 0);
  const accepted = await read({
    method: "POST",
    headers: { origin, "X-Nothing-Playback": "1" },
  });
  assert.equal(accepted.headers.get("cache-control"), "no-store");
  assert.equal(accepted.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(await accepted.json(), { token: "short-lived" });
});

test("browser receiver capability is single-use and revocation closes a waiting browser immediately", async () => {
  const { openSpotifyReceiver } = await import("../src/spotify-receiver");
  let entry!: URL,
    calls = 0,
    current = true;
  const receiver = await openSpotifyReceiver(
    async () => {
      calls++;
      return "player-token";
    },
    async (url) => {
      entry = new URL(url);
    },
    () => current,
  );
  const post = (route: string, key: string, origin = entry.origin) =>
    fetch(entry.origin + route, {
      method: "POST",
      headers: { Origin: origin, "X-Nothing-Playback": key },
    });
  try {
    const stub = await fetch(entry.origin);
    assert.equal(stub.status, 200);
    assert.ok(
      stub.headers
        .get("content-security-policy")
        ?.includes("frame-ancestors 'none'"),
    );
    assert.equal((await stub.text()).includes(entry.hash.slice(1)), false);
    const initial = entry.hash.slice(1);
    assert.equal(
      (await post("/claim", initial, "https://example.org")).status,
      403,
    );
    assert.equal((await post("/claim", "unrelated")).status, 403);
    const accepted = await post("/claim", initial);
    assert.equal(accepted.status, 200);
    const { key } = await accepted.json();
    assert.notEqual(key, initial);
    assert.equal((await post("/claim", initial)).status, 403);
    assert.equal((await post("/token", initial)).status, 403);
    assert.equal(
      (await post("/token", key, "https://example.org")).status,
      403,
    );
    assert.equal(calls, 0);
    const authorised = await post("/token", key);
    assert.equal(authorised.headers.get("cache-control"), "no-store");
    assert.deepEqual(await authorised.json(), { token: "player-token" });
    const watching = post("/watch", key).then(
      (response) => response.status,
      () => 0,
    );
    await new Promise((done) => setTimeout(done, 15));
    current = false;
    receiver.stop();
    assert.ok([0, 410].includes(await watching));
    await assert.rejects(post("/token", key));
    assert.equal(receiver.active, false);
  } finally {
    receiver.stop();
  }
});

test("revoked refresh or a delayed login cannot restore a disconnected session", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nm-spotify-expiry-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const vault = new SpotifyVault(dir, keyring);
  vault.rememberClient(clientId);
  vault.save(clientId, sample());
  let networkDown = true;
  const auth = new DesktopSpotifyAuth(vault, async () => {}, {
    exchange: async () => sample(),
    refresh: async () => {
      if (networkDown) throw Error("Temporary network error");
      throw Object.assign(Error("Authorisation expired"), {
        code: "invalid_grant",
      });
    },
  });
  await assert.rejects(auth.token(), /Temporary/);
  assert.ok(auth.session().authenticated);
  networkDown = false;
  await assert.rejects(auth.token(), /expired/);
  assert.equal(auth.session().authenticated, false);
  assert.equal(existsSync(vault.credentials), false);
  let started!: () => void;
  const opening = new Promise<void>((resolve) => {
    started = resolve;
  });
  const login = new DesktopSpotifyAuth(vault, async () => {
    started();
    return new Promise<never>(() => {});
  });
  const pending = login.login(clientId);
  await opening;
  login.cancel();
  await assert.rejects(pending, /cancelled/);
  assert.equal(login.session().authenticated, false);
});
