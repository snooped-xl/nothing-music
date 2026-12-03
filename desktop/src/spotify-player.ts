// SPDX-License-Identifier: AGPL-3.0-only
// This entry point lives in a separate secure origin without access to Electron's music bridge.
type SdkPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  pause(): Promise<void>;
  addListener(
    event: string,
    listener: (value: { device_id?: string; message?: string }) => void,
  ): void;
};
interface SpotifySdkWindow extends Window {
  Spotify?: {
    Player: new (options: {
      name: string;
      getOAuthToken: (receive: (value: string) => void) => void;
      volume: number;
    }) => SdkPlayer;
  };
  onSpotifyWebPlaybackSDKReady?: () => void;
}
const host = window as SpotifySdkWindow;
const parentOrigin = "music-app://player";
const send = (status: string, detail = "") =>
  parent.postMessage(
    { source: "nothing-spotify-output", status, detail },
    parentOrigin,
  );
let player: SdkPlayer | undefined;
let watchdog: number | undefined;
function failed(detail: string) {
  clearTimeout(watchdog);
  player?.disconnect();
  player = undefined;
  send("unavailable", detail);
}
async function start() {
  try {
    await navigator.requestMediaKeySystemAccess("com.widevine.alpha", [
      {
        initDataTypes: ["cenc"],
        audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }],
      },
    ]);
  } catch {
    send(
      "unavailable",
      "This installation has no protected Spotify audio output. Choose a Spotify Connect device.",
    );
    return;
  }
  host.onSpotifyWebPlaybackSDKReady = () => {
    if (!host.Spotify) return;
    const sdk = new host.Spotify.Player({
      name: "Nothing Music on this computer",
      volume: 0.65,
      getOAuthToken(receive) {
        void fetch("/token", {
          method: "POST",
          headers: { "X-Nothing-Playback": "1" },
          cache: "no-store",
        })
          .then(async (response) => {
            if (!response.ok) throw Error();
            const { token } = await response.json();
            if (typeof token !== "string" || !token) throw Error();
            if (player === sdk) receive(token);
          })
          .catch(() => {
            if (player === sdk)
              failed("Spotify authorisation expired. Reconnect your account.");
          });
      },
    });
    player = sdk;
    sdk.addListener("ready", (event) => {
      if (player !== sdk || !event.device_id) return;
      clearTimeout(watchdog);
      send("ready", event.device_id);
    });
    sdk.addListener("not_ready", () => {
      if (player === sdk)
        send("unavailable", "This computer went offline in Spotify Connect.");
    });
    sdk.addListener("player_state_changed", () => {
      if (player === sdk) send("changed");
    });
    for (const event of [
      "initialization_error",
      "authentication_error",
      "account_error",
      "playback_error",
      "autoplay_failed",
    ]) {
      sdk.addListener(event, (e) => {
        if (player === sdk)
          failed(e?.message || "Spotify could not play on this computer.");
      });
    }
    void sdk
      .connect()
      .then((ok) => {
        if (!ok && player === sdk)
          failed("Spotify could not connect this computer.");
      })
      .catch(() => {
        if (player === sdk)
          failed("Could not connect this computer to Spotify.");
      });
  };
  const script = document.createElement("script");
  script.src = "https://sdk.scdn.co/spotify-player.js";
  script.onerror = () =>
    failed("Could not reach the Spotify playback service.");
  watchdog = window.setTimeout(
    () =>
      failed(
        "Spotify did not register this computer. Choose another output or try again.",
      ),
    20000,
  );
  document.head.append(script);
}
window.addEventListener("message", (event) => {
  if (event.origin !== parentOrigin || event.source !== parent) return;
  if (event.data === "activate") void player?.activateElement().catch(() => {});
  if (event.data === "pause") void player?.pause().catch(() => {});
});
window.addEventListener("pagehide", () => {
  clearTimeout(watchdog);
  player?.disconnect();
});
void start();
export {};
