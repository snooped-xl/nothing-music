// SPDX-License-Identifier: AGPL-3.0-only
import { NativeModules } from "react-native";

export type SpotifyAuthorization = {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
};

type NativeAuth = {
  authorize(clientId: string, scopes: readonly string[]): Promise<SpotifyAuthorization>;
  resume(): Promise<SpotifyAuthorization | null>;
  load(): Promise<string | null>;
  save(json: string | null): Promise<void>;
  cancel(): Promise<void>;
  redirectUri(): Promise<string>;

};

function native(): NativeAuth {
  const bridge = NativeModules.NothingSpotify as NativeAuth | undefined;
  if (!bridge) throw new Error("Update Nothing Music to connect Spotify.");
  return bridge;
}

export const spotifyNativeAuth = {
  authorize: async (clientId: string, scopes: readonly string[]) => native().authorize(clientId, scopes),
  resume: async () => native().resume(),
  load: async () => native().load(),
  save: async (json: string | null) => native().save(json),
  cancel: async () => native().cancel(),
  redirectUri: async () => native().redirectUri(),
};
