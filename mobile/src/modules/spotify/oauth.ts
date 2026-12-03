// SPDX-License-Identifier: AGPL-3.0-only

export const SPOTIFY_SCOPES = [
  "user-read-private",
  "user-library-read",
  "user-library-modify",
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public",
  "user-top-read",
  "user-read-recently-played",
  "user-read-playback-state",
  "user-read-currently-playing",
  "user-modify-playback-state",
];
export type SpotifyTokens = {
  accessToken: string;
  refreshToken: string;
  scope: string;
  expiresAt: number;
};
export class SpotifyAuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
export function spotifyAuthorizeUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}) {
  if (!/^[0-9a-f]{32}$/i.test(opts.clientId))
    throw Error("Enter the public Client ID from your Spotify app.");
  const params = new URLSearchParams({
    client_id: opts.clientId,
    response_type: "code",
    redirect_uri: opts.redirectUri,
    scope: [...SPOTIFY_SCOPES, "streaming", "user-read-email"].join(" "),
    state: opts.state,
    code_challenge_method: "S256",
    code_challenge: opts.challenge,
  });
  return "https://accounts.spotify.com/authorize?" + params.toString();
}
async function requestToken(
  fields: Record<string, string>,
  previous: SpotifyTokens | null,
  fetcher: typeof fetch,
) {
  const response = await fetcher("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code =
      typeof data?.error === "string" ? data.error : "token_request_failed";
    throw new SpotifyAuthError(
      code === "invalid_grant"
        ? "The Spotify authorisation expired or was revoked. Sign in again."
        : code === "invalid_client"
          ? "Spotify did not recognise this Client ID. Check its setup."
          : "Spotify could not authorise this request (" +
            response.status +
            ").",
      code,
    );
  }
  const refreshToken = data?.refresh_token ?? previous?.refreshToken;
  if (
    typeof data?.access_token !== "string" ||
    !data.access_token ||
    typeof refreshToken !== "string" ||
    !refreshToken ||
    !(typeof data.expires_in === "number" && data.expires_in > 0)
  ) {
    throw new SpotifyAuthError(
      "Spotify returned an incomplete session. Sign in again.",
      "invalid_response",
    );
  }
  return {
    accessToken: data.access_token as string,
    refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
    scope: String(data.scope ?? previous?.scope ?? ""),
  };
}
export function exchangeSpotifyCode(
  opts: {
    clientId: string;
    redirectUri: string;
    code: string;
    verifier: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<SpotifyTokens> {
  return requestToken(
    {
      grant_type: "authorization_code",
      client_id: opts.clientId,
      redirect_uri: opts.redirectUri,
      code: opts.code,
      code_verifier: opts.verifier,
    },
    null,
    fetcher,
  );
}
export function refreshSpotifyToken(
  clientId: string,
  previous: SpotifyTokens,
  fetcher: typeof fetch = fetch,
): Promise<SpotifyTokens> {
  return requestToken(
    {
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: previous.refreshToken,
    },
    previous,
    fetcher,
  );
}
