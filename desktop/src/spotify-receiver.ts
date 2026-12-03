// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { receiverPage, receiverScript } from "./spotify-receiver-page";

const policy = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "script-src 'self' https://sdk.scdn.co",
  "style-src 'unsafe-inline'",
  "connect-src 'self' https://*.spotify.com https://*.scdn.co https://*.spotifycdn.com https://*.spotifycdn.net wss://*.spotify.com",
  "frame-src https://sdk.scdn.co https://*.spotify.com",
  "media-src blob: https://*.scdn.co https://*.spotifycdn.com https://*.spotifycdn.net",
  "worker-src blob:",
  "img-src data: https://*.scdn.co",
].join("; ");

/** Explicit, session-only Connect output for Linux browsers that provide protected playback. */
export async function openSpotifyReceiver(
  token: () => Promise<string>,
  open: (url: string) => Promise<unknown>,
  shouldContinue: () => boolean,
) {
  let initial = randomBytes(32).toString("base64url");
  let key = "",
    origin = "",
    closed = false,
    watching: ServerResponse | undefined;
  let lastSeen = Date.now();
  const server = createServer(
    { requestTimeout: 10_000, headersTimeout: 8000, maxHeaderSize: 8192 },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Content-Security-Policy", policy);
      res.setHeader("X-Content-Type-Options", "nosniff");
      const respond = (code: number, body = "", mime = "text/plain") => {
        if (!res.destroyed && !res.writableEnded) {
          res.writeHead(code, { "Content-Type": mime });
          res.end(body);
        }
      };
      if (
        closed ||
        !origin ||
        "http://" + req.headers.host !== origin ||
        !shouldContinue()
      )
        return respond(403);
      if (req.method === "GET" && req.url === "/")
        return respond(200, receiverPage, "text/html; charset=utf-8");
      if (req.method === "GET" && req.url === "/receiver.js")
        return respond(200, receiverScript, "text/javascript; charset=utf-8");
      if (
        req.method !== "POST" ||
        req.headers.origin !== origin ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        return respond(403);
      const received = req.headers["x-nothing-playback"];
      if (req.url === "/claim") {
        if (!initial || received !== initial) return respond(403);
        initial = "";
        key = randomBytes(32).toString("base64url");
        lastSeen = Date.now();
        return respond(200, JSON.stringify({ key }), "application/json");
      }
      if (!key || received !== key) return respond(403);
      lastSeen = Date.now();
      if (req.url === "/close") {
        respond(200);
        stop();
        return;
      }
      if (req.url === "/watch") {
        // Resolve the browser's outstanding keepalive request immediately when the session ends.
        watching?.end();
        watching = res;
        const finish = setTimeout(() => respond(204), 12_000);
        res.once("close", () => {
          clearTimeout(finish);
          if (watching === res) watching = undefined;
        });
        return;
      }
      if (req.url !== "/token") return respond(404);
      try {
        const access = await token();
        if (closed || !shouldContinue()) return respond(401);
        respond(200, JSON.stringify({ token: access }), "application/json");
      } catch {
        respond(401);
      }
    },
  );
  const cleanup = setInterval(() => {
    if (!shouldContinue() || Date.now() - lastSeen > 120_000) stop();
  }, 15_000);
  cleanup.unref();
  function stop() {
    if (closed) return;
    closed = true;
    initial = "";
    key = "";
    clearInterval(cleanup);
    if (watching && !watching.headersSent) watching.writeHead(410);
    watching?.end();
    server.close();
    server.closeAllConnections();
  }
  try {
    await new Promise<void>((ok, no) => {
      server.once("error", no);
      server.listen(0, "127.0.0.1", () => {
        server.removeListener("error", no);
        ok();
      });
    });
    origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    server.on("error", stop);
    if (!shouldContinue()) throw Error("Spotify account changed.");
    await open(origin + "/#" + initial);
    if (!shouldContinue()) throw Error("Spotify account changed.");
  } catch (error) {
    stop();
    throw error;
  }
  return {
    stop,
    get active() {
      return !closed;
    },
  };
}
