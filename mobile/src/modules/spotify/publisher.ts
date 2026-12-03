// SPDX-License-Identifier: AGPL-3.0-only

/** Public OAuth app ID supplied by the publisher when creating both release bundles. */
const configuredClientId =
  process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID?.trim() || "";
export const SPOTIFY_PUBLISHER_CLIENT_ID = /^[a-f\d]{32}$/i.test(
  configuredClientId,
)
  ? configuredClientId
  : "";
