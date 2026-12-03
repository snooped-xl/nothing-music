// SPDX-License-Identifier: AGPL-3.0-only
import { contextBridge, ipcRenderer } from "electron";
const call = (name: string, ...args: unknown[]) =>
  ipcRenderer.invoke("music:" + name, ...args);
contextBridge.exposeInMainWorld("music", {
  spotifySetup: (destination: string) => call("spotifySetup", destination),
  spotifyBrowserReceiver: (start: boolean) => call("spotifyBrowserReceiver", start),
  spotifySession: () => call("spotifySession"),
  spotifyLogin: (id: string) => call("spotifyLogin", id),
  spotifyCancel: () => call("spotifyCancel"),
  spotifyDisconnect: () => call("spotifyDisconnect"),
  spotifyRequest: (method: string, args?: unknown) => call("spotifyRequest", method, args),
  spotifyTrackPage: (id: string) => call("spotifyTrackPage", id),
  background: (enabled?: boolean) => call("background", enabled),
  onTransport: (receive: (action: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) =>
      receive(action);
    ipcRenderer.on("music:transport", listener);
    return () => ipcRenderer.removeListener("music:transport", listener);
  },
  onMaximized: (receive: (value: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, value: boolean) =>
      receive(value);
    ipcRenderer.on("music:maximized", listener);
    return () => ipcRenderer.removeListener("music:maximized", listener);
  },
  window: (action: string) => call("window", action),
  pickFont: () => call("pickFont"),
  providerLyrics: (id: string, provider: unknown) =>
    call("providerLyrics", id, provider),
  lyrics: (hash: string) => call("lyrics", hash),
  setLyrics: (hash: string, text: string) => call("setLyrics", hash, text),
  pickLyrics: () => call("pickLyrics"),
  pickArt: (key: string) => call("pickArt", key),
  importList: () => call("importList"),
  exportList: (name: string, ids: string[]) => call("exportList", name, ids),
  view: () => call("view"),
  addFolder: () => call("addFolder"),
  scan: () => call("scan"),
  edit: (action: string, id: string, value?: unknown) =>
    call("edit", action, id, value),
  pairing: () => call("pairing"),
  requestSync: () => call("requestSync"),
  revoke: () => call("revoke"),
});
