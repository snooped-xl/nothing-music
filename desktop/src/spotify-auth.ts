// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SafeStorage } from "electron";
import {
  exchangeSpotifyCode,
  refreshSpotifyToken,
  spotifyAuthorizeUrl,
  type SpotifyTokens,
} from "../../mobile/src/modules/spotify/oauth";
import { SPOTIFY_PUBLISHER_CLIENT_ID } from "../../mobile/src/modules/spotify/publisher";
import { listenForSpotify } from "./spotify-loopback";

export type DesktopSpotifySession = {
  clientId: string;
  authenticated: boolean;
  persistent: boolean;
  loggingIn: boolean;
};
const valid = (id: unknown): id is string =>
  typeof id === "string" && /^[a-fA-F0-9]{32}$/.test(id);

export class SpotifyVault {
  readonly credentials: string;
  private readonly settings: string;
  constructor(
    dir: string,
    private readonly storage: Pick<
      SafeStorage,
      | "isEncryptionAvailable"
      | "getSelectedStorageBackend"
      | "encryptString"
      | "decryptString"
    >,
  ) {
    this.credentials = join(dir, "spotify-session.bin");
    this.settings = join(dir, "spotify-client.json");
  }
  get secure() {
    try {
      // On Linux the basic_text fallback uses a public password. Only store a session with a real keyring.
      return (
        this.storage.isEncryptionAvailable() &&
        ["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"].includes(
          this.storage.getSelectedStorageBackend(),
        )
      );
    } catch {
      return false;
    }
  }
  clientId() {
    try {
      const id = JSON.parse(readFileSync(this.settings, "utf8"));
      return valid(id) ? id : "";
    } catch {
      return "";
    }
  }
  private write(path: string, data: string | Buffer) {
    const tmp = path + "." + randomBytes(8).toString("hex") + ".tmp";
    try {
      writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  rememberClient(id: string) {
    this.write(this.settings, JSON.stringify(id));
  }
  restore(clientId: string): SpotifyTokens | undefined {
    if (!clientId || !this.secure) return;
    try {
      const saved = JSON.parse(
        this.storage.decryptString(readFileSync(this.credentials)),
      );
      if (
        saved.clientId === clientId &&
        typeof saved.refreshToken === "string" &&
        saved.refreshToken &&
        typeof saved.scope === "string"
      ) {
        return {
          accessToken: "",
          expiresAt: 0,
          refreshToken: saved.refreshToken,
          scope: saved.scope,
        };
      }
    } catch {
      /* Keyring may be locked, or the user has never signed in. */
    }
  }
  save(clientId: string, { refreshToken, scope }: SpotifyTokens) {
    if (!this.secure) return false;
    this.write(
      this.credentials,
      this.storage.encryptString(
        JSON.stringify({ clientId, refreshToken, scope }),
      ),
    );
    return true;
  }
  clear() {
    rmSync(this.credentials, { force: true });
  }
}

export class DesktopSpotifyAuth {
  private clientId: string;
  private tokens?: SpotifyTokens;
  private persistent = false;
  private pending?: AbortController;
  private refreshing?: Promise<string>;
  private version = 0;
  constructor(
    private readonly vault: SpotifyVault,
    private readonly openBrowser: (url: string) => Promise<unknown>,
    private readonly oauth = {
      exchange: exchangeSpotifyCode,
      refresh: refreshSpotifyToken,
    },
  ) {
    this.clientId = vault.clientId() || SPOTIFY_PUBLISHER_CLIENT_ID;
    this.tokens = vault.restore(this.clientId);
    this.persistent = !!this.tokens;
  }
  session(): DesktopSpotifySession {
    return {
      clientId: this.clientId,
      authenticated: !!this.tokens,
      persistent: this.tokens ? this.persistent : this.vault.secure,
      loggingIn: !!this.pending,
    };
  }
  cancel() {
    this.pending?.abort();
  }
  disconnect() {
    this.version++;
    this.cancel();
    this.refreshing = undefined;
    this.tokens = undefined;
    this.persistent = false;
    this.vault.clear();
  }
  private keep(clientId: string, tokens: SpotifyTokens) {
    this.clientId = clientId;
    this.tokens = tokens;
    try {
      this.persistent = this.vault.save(clientId, tokens);
    } catch {
      this.persistent = false;
    }
    if (!this.persistent) this.vault.clear();
  }
  async login(clientId: string) {
    if (!valid(clientId))
      throw Error(
        "Enter the 32-character Spotify client ID from your app dashboard.",
      );
    if (this.pending)
      throw Error("Spotify sign-in is already open in your browser.");
    const generation = this.version;
    const controller = new AbortController();
    this.pending = controller;
    try {
      const verifier = randomBytes(64).toString("base64url");
      const state = randomBytes(32).toString("base64url");
      const challenge = createHash("sha256")
        .update(verifier)
        .digest("base64url");
      const callback = await listenForSpotify(state, controller.signal);
      controller.signal.throwIfAborted();
      const redirectUri = callback.redirect;
      const launching = this.openBrowser(
        spotifyAuthorizeUrl({ clientId, redirectUri, state, challenge }),
      );
      // Some system launchers stay alive while the browser is open.
      const launchFailure = launching.then(() => new Promise<never>(() => {}));
      const code = await Promise.race([callback.result, launchFailure]);
      controller.signal.throwIfAborted();
      const tokens = await this.oauth.exchange(
        { clientId, redirectUri, code, verifier },
        (url, init) =>
          fetch(url, {
            ...init,
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(30_000),
            ]),
          }),
      );
      if (controller.signal.aborted || this.version !== generation)
        throw Error("Spotify sign-in cancelled.");
      this.version++;
      this.refreshing = undefined;
      this.vault.rememberClient(clientId);
      this.keep(clientId, tokens);
    } finally {
      controller.abort();
      if (this.pending === controller) this.pending = undefined;
    }
    return this.session();
  }
  async token(forceRefresh = false): Promise<string> {
    const previous = this.tokens;
    if (!previous) throw Error("Sign in to Spotify first.");
    if (
      !forceRefresh &&
      previous.accessToken &&
      previous.expiresAt > Date.now() + 60_000
    )
      return previous.accessToken;
    if (this.refreshing) return this.refreshing;
    const generation = this.version;
    const task = this.oauth
      .refresh(this.clientId, previous)
      .then((next) => {
        if (this.version !== generation || this.tokens !== previous)
          throw Error("Spotify account changed. Try again.");
        this.keep(this.clientId, next);
        return next.accessToken;
      })
      .catch((error) => {
        if (this.version === generation && error?.code === "invalid_grant")
          this.disconnect();
        throw error;
      });
    this.refreshing = task;
    try {
      return await task;
    } finally {
      if (this.refreshing === task) this.refreshing = undefined;
    }
  }
}
