import type { DesktopLibrary } from "./library";
export type Track = ReturnType<DesktopLibrary["view"]>["tracks"][number];
export type View = ReturnType<DesktopLibrary["view"]> & {
  server: {
    paired?: number;
    lastSync?: number;
    lastError?: string;
    requested?: boolean;
  };
};
export type Playlist = View["playlists"][number];
declare global {
  interface Window {
    music: {
      spotifySetup(destination: "dashboard" | "device" | "permissions"): Promise<void>;
      spotifyBrowserReceiver(start: boolean): Promise<void>;
      spotifySession(): Promise<import("./spotify-auth").DesktopSpotifySession>;
      spotifyLogin(clientId: string): Promise<import("./spotify-auth").DesktopSpotifySession>;
      spotifyCancel(): Promise<void>;
      spotifyDisconnect(): Promise<void>;
      spotifyRequest: import("../../mobile/src/modules/spotify/api").SpotifyCall;
      spotifyTrackPage(id: string): Promise<void>;
      background(enabled?: boolean): Promise<boolean>;
      onMaximized(fn: (value: boolean) => void): () => void;
      onTransport(fn: (action: string) => void): () => void;
      view(): Promise<View>;
      scan(): Promise<View>;
      addFolder(): Promise<View>;
      edit(action: string, id: string, input?: unknown): Promise<View>;
      pairing(): Promise<{ code: string; qr: string }[]>;
      requestSync(): Promise<View>;
      revoke(): Promise<View>;
      pickFont(): Promise<boolean>;
      providerLyrics(
        id: string,
        provider: import("./providers").Provider,
      ): Promise<string>;
      window(action: string): Promise<boolean>;
      lyrics(hash: string): Promise<string>;
      setLyrics(hash: string, text: string): Promise<void>;
      pickLyrics(): Promise<string | undefined>;
      pickArt(key: string): Promise<boolean>;
      importList(): Promise<{ id: string; missing: number } | undefined>;
      exportList(name: string, ids: string[]): Promise<void>;
    };
  }
}
export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
export function clock(seconds: number) {
  return Number.isFinite(seconds)
    ? Math.floor(seconds / 60) +
        ":" +
        String(Math.floor(seconds % 60)).padStart(2, "0")
    : "0:00";
}
export const artistNames = (t: Track) =>
  t.artistNames?.length && t.artist === t.artistNames.join(", ")
    ? t.artistNames
    : t.artistNames?.length && t.artistNames.includes(t.artist)
      ? t.artistNames
      : [t.artist || "Unknown artist"];
export const coverURL = (hash: string, version = 0, group = "") =>
  "/cover/" +
  hash +
  "?v=" +
  version +
  (group ? "&group=" + encodeURIComponent(group) : "");
