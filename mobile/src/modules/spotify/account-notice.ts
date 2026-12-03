// SPDX-License-Identifier: AGPL-3.0-only
export const SPOTIFY_NOTICE_TITLE = "Spotify account terms and privacy";
export const SPOTIFY_ACCEPT = "Agree and continue";
export const SPOTIFY_AGREEMENT_KEY = "spotify.accountAgreement.v1";

export function spotifyAccountNotice(platform: "android" | "desktop") {
  return [
    {
      title: "What you share",
      body:
        "Spotify asks you to authorise access to your profile, saved music, playlists, top tracks, recent plays, devices and playback state. " +
        (platform === "desktop"
          ? "Spotify’s desktop playback SDK also requests your email permission. "
          : "") +
        "Nothing Music sends your searches, playback commands and requested library or playlist changes directly to Spotify.",
    },
    {
      title: "On this device",
      body:
        (platform === "android"
          ? "Nothing Music protects your sign-in tokens with Android Keystore."
          : "Nothing Music encrypts a saved refresh token using your system keyring when available. Otherwise your sign-in lasts for this session.") +
        " Account views use temporary data. In the Spotify account menu, select Disconnect Spotify to clear this device’s sign-in. You can also revoke access in Spotify’s account settings under Apps.",
    },
    {
      title: "Spotify pages",
      body: "Spotify handles your password and may use cookies on its sign-in and player pages. You can manage browser cookies in your browser settings.",
    },
    {
      title: "Terms for Spotify services",
      body: "You agree not to modify or create derivative works of Spotify’s platform, service or content. To the extent permitted by law, you agree not to reverse-engineer, decompile, disassemble or reduce them to human-readable form. Your rights to Nothing Music’s own code under its AGPL licence remain yours.",
    },
    {
      title: "Responsibility",
      body: "The publisher is responsible for Nothing Music and makes no representations or warranties on Spotify’s behalf. It disclaims implied warranties of merchantability, fitness for a particular purpose and non-infringement for Spotify’s platform, service and content. To the extent permitted by law, Spotify and other third parties have no liability for Nothing Music. Spotify is a third-party beneficiary of this agreement and the app’s privacy policy and may directly enforce this agreement.",
    },
  ];
}
