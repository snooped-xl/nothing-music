// SPDX-License-Identifier: AGPL-3.0-only
import { hostname } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  Tray,
  Menu,
} from "electron";
import { mkdir, copyFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { audioResponse } from "./audio-response";
import { fetchLyric } from "./providers";
import { mediaFiles } from "./media-files";
import QRCode from "qrcode";
import { createSpotifyApi } from "../../mobile/src/modules/spotify/api";
import { DesktopSpotifyAuth, SpotifyVault } from "./spotify-auth";
import { openSpotifyReceiver } from "./spotify-receiver";
import { spotifySdkResponse } from "./spotify-sdk-response";
import { DesktopLibrary } from "./library";
import { startServer } from "./server";
import { isHash } from "../../mobile/src/modules/library-sync/model";

// Use the desktop portal for Spotify sign-in, device setup and attribution.
const launchExternal = promisify(execFile);

protocol.registerSchemesAsPrivileged([
  {
    scheme: "music-app",
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      corsEnabled: true,
      supportFetchAPI: true,
    },
  },
]);
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

app
  .whenReady()
  .then(async () => {
    if (!primary) return;
    const profile = app.getPath("userData");
    await mkdir(profile, { recursive: true });
    const library = new DesktopLibrary(
      join(profile, "library.sqlite"),
      join(app.getPath("music"), "Nothing Music"),
    );
    const server = await startServer(library, profile).catch(
      (error: Error) => ({ error: error.message }),
    );
    async function openSpotifyBrowser(url: string) {
      try { await launchExternal("xdg-open", [url]); }
      catch { throw Error("Could not open the browser. Check your default browser and try again."); }
    }
    const spotify = new DesktopSpotifyAuth(new SpotifyVault(profile, safeStorage), openSpotifyBrowser);
    let receiver: Awaited<ReturnType<typeof openSpotifyReceiver>> | undefined;
    let receiverVersion = 0;
    function stopReceiver() {
      receiverVersion++;
      receiver?.stop();
      receiver = undefined;
    }
    const spotifyRequest = createSpotifyApi(force => spotify.token(force));
    let window: BrowserWindow;
    const view = () => ({
      ...library.view(),
      server: "error" in server ? { lastError: server.error } : server.status(),
    });
    const files = mediaFiles(library, profile, () => window);
    protocol.handle("music-app", async (request) => {
      const url = new URL(request.url);
      if (url.host === "spotify-player") return spotifySdkResponse(request,
        file => net.fetch(pathToFileURL(join(__dirname, file)).href), () => spotify.token());
      if (
        url.hostname !== "player" ||
        !["GET", "HEAD"].includes(request.method)
      )
        return new Response(null, { status: 404 });
      const match = /^\/(audio|cover)\/([a-f0-9]{64})$/.exec(url.pathname);
      if (match) {
        const [, kind, hash] = match;
        const copy = await library.readableCopy(hash);
        const entry = library.audio(hash);
        if (!copy || !entry) return new Response(null, { status: 404 });
        if (kind === "cover") {
          const bytes = await files.cover(
            hash,
            copy.path,
            entry.audio.filename,
            entry.displayAlbum,
            url.searchParams.get("group") ?? undefined,
          );
          if (bytes)
            return new Response(new Uint8Array(bytes), {
              headers: {
                "Content-Type": "image/png",
                "Cache-Control": "no-store",
              },
            });
          if (url.searchParams.get("record") === "1")
            return new Response(null, {
              status: 204,
              headers: { "Cache-Control": "no-store" },
            });
          const placeholder = await net.fetch(
            pathToFileURL(join(__dirname, "music-glyph.png")).href,
          );
          return new Response(placeholder.body, {
            headers: {
              "Content-Type": "image/png",
              "Cache-Control": "no-store",
            },
          });
        }
        return audioResponse(request, copy);
      }
      if (url.pathname === "/custom-font") {
        const file = join(profile, "desktop-font");
        if (!(await stat(file).catch(() => undefined))?.isFile())
          return new Response(null, { status: 404 });
        return net.fetch(pathToFileURL(file).href);
      }
      const asset = url.pathname.slice(1);
      if (
        !/^(?:index\.html|renderer\.(?:js|css)|pitch-processor\.js|music-glyph\.png|app-icon\.png|fonts\/[a-zA-Z0-9_-]+\.(?:otf|ttf)|icons\/[a-z0-9-]+\.svg|translations\/[a-zA-Z0-9_-]+\.json)$/.test(
          asset,
        )
      )
        return new Response(null, { status: 404 });
      return net.fetch(pathToFileURL(join(__dirname, asset)).href);
    });
    let largeBounds: Electron.Rectangle | undefined;
    let restoreMaximized = false;
    let tray: Tray | undefined;
    let quitting = false;
    function showPlayer() {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
    function background(enabled: boolean) {
      if (enabled && !tray) {
        tray = new Tray(join(__dirname, "app-icon.png"));
        tray.setToolTip("Nothing Music");
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: "Open Nothing Music", click: showPlayer },
            ...[
              ["Play / pause", "toggle"],
              ["Previous track", "previous"],
              ["Next track", "next"],
            ].map(([label, action]) => ({
              label,
              click: () => window.webContents.send("music:transport", action),
            })),
            { type: "separator" },
            { label: "Quit", click: () => app.quit() },
          ]),
        );
        tray.on("click", showPlayer);
      } else if (!enabled && tray) {
        tray.destroy();
        tray = undefined;
      }
      return !!tray;
    }
    const handlers: Record<string, (...args: any[]) => unknown> = {
      spotifySession: () => spotify.session(),
      spotifyLogin: (clientId: string) => { stopReceiver(); return spotify.login(clientId); },
      spotifyCancel: () => spotify.cancel(),
      spotifyDisconnect: () => { stopReceiver(); spotify.disconnect(); },
      async spotifySetup(destination: unknown) {
        if (destination === "device") {
          try { await launchExternal("xdg-open", ["spotify:"]); }
          catch { await launchExternal("xdg-open", ["https://open.spotify.com/"]); }
          return;
        }
        const url = destination === "dashboard" ? "https://developer.spotify.com/dashboard" :
          destination === "permissions" ? "https://www.spotify.com/account/apps/" : "";
        if (!url) throw Error("Unknown Spotify destination.");
        await launchExternal("xdg-open", [url]);
      },
      async spotifyBrowserReceiver(start: unknown) {
        if (typeof start !== "boolean") throw Error("Choose a browser audio action.");
        if (!start) { stopReceiver(); return; }
        if (!spotify.session().authenticated) throw Error("Sign in to Spotify first.");
        stopReceiver();
        const version = receiverVersion;
        const current = () => version === receiverVersion && spotify.session().authenticated;
        const opened = await openSpotifyReceiver(() => spotify.token(), openSpotifyBrowser, current);
        if (current()) receiver = opened; else opened.stop();
      },
      spotifyRequest,
      async spotifyTrackPage(id: unknown) {
        if (typeof id !== "string" || !/^[A-Za-z0-9]{22}$/.test(id))
          throw Error("Choose a Spotify track.");
        await openSpotifyBrowser("https://open.spotify.com/track/" + id);
      },
      background(enabled) {
        if (typeof enabled !== "boolean") return !!tray;
        const active = background(enabled);
        library.db
          .prepare(
            "INSERT OR REPLACE INTO presentation VALUES ('background',?)",
          )
          .run(String(active));
        return active;
      },
      window(action) {
        if (action === "compact") {
          if (!largeBounds) {
            restoreMaximized = window.isMaximized();
            largeBounds = window.getNormalBounds();
            if (restoreMaximized) window.unmaximize();
            window.setMinimumSize(440, 100);
            window.setSize(550, 130);
            window.setAlwaysOnTop(true);
          } else {
            window.setAlwaysOnTop(false);
            window.setMinimumSize(630, 560);
            window.setBounds(largeBounds);
            if (restoreMaximized) window.maximize();
            largeBounds = undefined;
          }
          return !!largeBounds;
        }
        if (action === "minimize") window.minimize();
        if (action === "maximize")
          window.isMaximized() ? window.unmaximize() : window.maximize();
        if (action === "close") {
          window.close();
          return false;
        }
        if (action === "fullscreen")
          window.setFullScreen(!window.isFullScreen());
        return window.isMaximized();
      },
      async pickFont() {
        const out = await dialog.showOpenDialog(window, {
          properties: ["openFile"],
          filters: [
            { name: "Fonts", extensions: ["otf", "ttf", "woff", "woff2"] },
          ],
        });
        const file = out.filePaths[0];
        if (!file) return false;
        if ((await stat(file)).size > 16 * 1024 * 1024)
          throw Error("Choose a font smaller than 16 MB.");
        await copyFile(file, join(profile, "desktop-font"));
        return true;
      },
      async providerLyrics(id, provider) {
        const t = library.view().tracks.find((t) => t.id === id);
        if (t) return fetchLyric(provider, t);
      },
      lyrics(hash) {
        if (isHash(hash)) return files.lyrics(hash);
      },
      setLyrics(hash, text) {
        if (isHash(hash) && typeof text === "string")
          files.setLyrics(hash, text);
      },
      pickLyrics() {
        return files.pickLyrics();
      },
      pickArt(key) {
        if (typeof key === "string" && key.length < 2048)
          return files.pickArt(key);
      },
      importList() {
        return files.importList();
      },
      exportList(name, ids) {
        if (typeof name === "string" && Array.isArray(ids))
          return files.exportList(name, ids);
      },
      view,
      async addFolder() {
        const result = await dialog.showOpenDialog(window, {
          properties: ["openDirectory"],
        });
        if (!result.canceled && result.filePaths[0])
          await library.addFolder(result.filePaths[0]);
        return view();
      },
      async scan() {
        files.clearMissing();
        await library.scan();
        return view();
      },
      edit(action, id, value) {
        library.edit(action, id, value);
        return view();
      },
      async pairing() {
        if ("error" in server) throw new Error(server.error);
        let codes: string[];
        try {
          codes = server.pairing();
        } catch {
          codes = server.pairing([hostname() + ".local"]);
        }
        return Promise.all(
          codes.map(async (code) => ({
            code,
            qr: await QRCode.toDataURL(code, { margin: 1 }),
          })),
        );
      },
      async requestSync() {
        await library.scan();
        library.state.syncRequested = true;
        library.save();
        return view();
      },
      async revoke() {
        if (!("error" in server)) await server.revoke();
        return view();
      },
    };
    for (const [name, handler] of Object.entries(handlers)) {
      ipcMain.handle("music:" + name, (event, ...args) => {
        if (
          !event.senderFrame?.url.startsWith("music-app://player/") ||
          event.sender !== window?.webContents ||
          event.senderFrame !== window.webContents.mainFrame
        ) {
          throw new Error("Unrecognised music window.");
        }
        return handler(...args);
      });
    }
    window = new BrowserWindow({
      width: 1260,
      height: 840,
      frame: false,
      minWidth: 630,
      minHeight: 560,
      backgroundColor: "#000000",
      title: "Nothing Music",
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, "preload.cjs"),
        contextIsolation: true,
        sandbox: true,
      },
    });
    window.on("maximize", () =>
      window.webContents.send("music:maximized", true),
    );
    window.on("unmaximize", () =>
      window.webContents.send("music:maximized", false),
    );
    window.on("close", (event) => {
      if (tray && !quitting) {
        event.preventDefault();
        window.hide();
      }
    });
    app.on("before-quit", () => {
      quitting = true;
      stopReceiver();
      spotify.cancel();
      tray?.destroy();
      tray = undefined;
    });
    if (
      library.db
        .prepare("SELECT value FROM presentation WHERE key='background'")
        .get()?.value === "true"
    ) {
      try {
        background(true);
      } catch (error) {
        console.warn("Tray unavailable", error);
      }
    }
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    // The first release kept this setting in the renderer’s file origin.
    const upgraded = library.db
      .prepare("SELECT value FROM presentation WHERE key='desktop-origin'")
      .get();
    if (!upgraded) {
      await window.loadFile(join(__dirname, "legacy.html"));
      const previous = await window.webContents.executeJavaScript(
        "localStorage.getItem('priorityShuffle')",
      );
      library.db
        .prepare(
          "INSERT OR REPLACE INTO presentation VALUES ('desktop-origin', ?)",
        )
        .run(previous === "false" ? "false" : "true");
    }
    const priority = library.db
      .prepare("SELECT value FROM presentation WHERE key='desktop-origin'")
      .get()?.value;
    void library.scan().catch(console.error);
    await window.loadURL(
      "music-app://player/index.html" +
        (priority === "false" ? "?priority=off" : ""),
    );
    if (process.argv.includes("--smoke-test")) {
      console.log("Nothing Music desktop loaded");
      app.quit();
      return;
    }
    app.on("second-instance", showPlayer);
    app.on("before-quit", () => {
      if (!("error" in server)) server.close();
    });
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
app.on("window-all-closed", () => app.quit());
