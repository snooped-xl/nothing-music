// SPDX-License-Identifier: AGPL-3.0-only
import { useSyncExternalStore } from "react";
import { createSpotifyApi } from "./api";
import { SPOTIFY_PUBLISHER_CLIENT_ID } from "./publisher";
import { spotifyNativeAuth } from "./nativeAuth";
import {
  exchangeSpotifyCode,
  refreshSpotifyToken,
  SPOTIFY_SCOPES,
  type SpotifyTokens,
  SpotifyAuthError,
} from "./oauth";

const configuredId = SPOTIFY_PUBLISHER_CLIENT_ID;
type Session = {
  status: "loading" | "setup" | "connecting" | "ready";
  clientId: string;
  error: string;
  generation: number;
};
type Credentials = { clientId: string; tokens: SpotifyTokens };
let state: Session = {
  status: "loading",
  clientId: configuredId,
  error: "",
  generation: 0,
};
let credentials: Credentials | null = null;
let refresh: Promise<string> | undefined;
let initial: Promise<boolean> | undefined;
let writes = Promise.resolve();
const subscribers = new Set<() => void>();
function update(changes: Partial<Session>) {
  state = { ...state, ...changes };
  subscribers.forEach((fn) => fn());
}
function persist(next: Credentials | null) {
  const pending = writes.then(() =>
    spotifyNativeAuth.save(next ? JSON.stringify(next) : null),
  );
  writes = pending.catch(() => {});
  return pending;
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
export function useSpotifySession() {
  return useSyncExternalStore(subscribe, () => state);
}
export function errorText(e: unknown) {
  return e instanceof Error
    ? e.message
    : "Spotify could not complete this request.";
}
async function finishAuth(
  result: Awaited<ReturnType<typeof spotifyNativeAuth.authorize>>,
  generation: number,
) {
  const tokens = await exchangeSpotifyCode(result);
  if (state.generation !== generation) return;
  const next = { clientId: result.clientId, tokens };
  await persist(next);
  if (state.generation !== generation) return;
  credentials = next;
  update({ status: "ready", clientId: result.clientId, error: "" });
}
async function restore() {
  let resumed = false;
  try {
    const json = await spotifyNativeAuth.load();
    if (json) {
      const record = JSON.parse(json) as Credentials;
      if (
        /^[a-f0-9]{32}$/i.test(record.clientId) &&
        record.tokens?.refreshToken &&
        Number.isFinite(record.tokens?.expiresAt)
      )
        credentials = record;
    }
    const result = await spotifyNativeAuth.resume();
    if (result) {
      resumed = true;
      await finishAuth(result, state.generation);
    } else
      update({
        clientId: credentials?.clientId || configuredId,
        status: credentials ? "ready" : "setup",
      });
  } catch (e) {
    update({ status: credentials ? "ready" : "setup", error: errorText(e) });
  }
  return resumed;
}
export function restoreSpotifySession() {
  return (initial ??= restore());
}

export async function connectSpotify(clientId: string) {
  await restoreSpotifySession();
  if (state.status === "connecting") return;
  const id = clientId.trim();
  if (!/^[a-f0-9]{32}$/i.test(id))
    throw new Error(
      "Enter the 32-character Client ID from your Spotify developer dashboard.",
    );
  const generation = state.generation + 1;
  update({ status: "connecting", clientId: id, generation, error: "" });
  try {
    const result = await spotifyNativeAuth.authorize(id, SPOTIFY_SCOPES);
    if (state.generation === generation) await finishAuth(result, generation);
  } catch (e) {
    if (state.generation === generation)
      update({ status: "setup", error: errorText(e) });
  }
}
export async function cancelSpotifyLogin() {
  update({ status: "setup", generation: state.generation + 1, error: "" });
  await spotifyNativeAuth.cancel();
}
export async function disconnectSpotify() {
  // Invalidate executing calls before enqueuing the clear behind any pending credential write.
  const previous = credentials;
  update({ status: "loading", generation: state.generation + 1, error: "" });
  credentials = null;
  refresh = undefined;
  try {
    await persist(null);
    update({ status: "setup" });
  } catch (e) {
    credentials = previous;
    update({ status: previous ? "ready" : "setup", error: errorText(e) });
  }
}
async function token(force: boolean) {
  const current = credentials;
  if (!current) throw new Error("Sign in to Spotify to continue.");
  if (!force && current.tokens.expiresAt > Date.now() + 60_000)
    return current.tokens.accessToken;
  if (!refresh) {
    const generation = state.generation;
    const pending = refreshSpotifyToken(current.clientId, current.tokens).then(
      async (tokens) => {
        if (state.generation !== generation)
          throw new Error("Spotify account changed.");
        const next = { clientId: current.clientId, tokens };
        await persist(next);
        if (state.generation !== generation)
          throw new Error("Spotify account changed.");
        credentials = next;
        return tokens.accessToken;
      },
      async (error) => {
        if (
          state.generation === generation &&
          error instanceof SpotifyAuthError &&
          error.code === "invalid_grant"
        ) {
          await disconnectSpotify();
          update({ error: "Your Spotify session has expired. Sign in again." });
        }
        throw error;
      },
    );
    refresh = pending;
    const forget = () => {
      if (refresh === pending) refresh = undefined;
    };
    void pending.then(forget, forget);
  }
  return refresh;
}
export const spotifyApi = createSpotifyApi(token);
