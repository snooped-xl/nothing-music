// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const spotifyRedirectPath = "/spotify/callback";
export const spotifyRegistrationUri = "http://127.0.0.1" + spotifyRedirectPath;

/** Bind before opening the browser, and accept one matching OAuth response. */
export async function listenForSpotify(
  state: string,
  signal: AbortSignal,
  timeoutMs = 180_000,
) {
  signal.throwIfAborted();
  let resolve!: (code: string) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<string>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  // Binding and launching the user's browser can take longer than cancellation.
  void result.catch(() => {});
  let authority = "";
  let settled = false;
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 },
    (req, res) => {
      const respond = (status: number, text: string) => {
        res.writeHead(status, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'",
          Connection: "close",
        });
        res.end(text);
      };
      if (
        settled ||
        req.method !== "GET" ||
        req.headers.host !== authority ||
        req.url?.split("?")[0] !== spotifyRedirectPath
      ) {
        respond(404, "Nothing here.");
        return;
      }
      const query = new URLSearchParams(
        req.url.slice(spotifyRedirectPath.length + 1),
      );
      if (query.getAll("state").length !== 1 || query.get("state") !== state) {
        respond(
          400,
          "This sign-in request does not match. Return to Nothing Music and try again.",
        );
        return;
      }
      const codes = query.getAll("code");
      if (query.has("error")) {
        respond(
          200,
          "Spotify sign-in was declined. You can return to Nothing Music.",
        );
        finish(new Error("Spotify sign-in was declined."));
      } else if (codes.length === 1 && codes[0] && codes[0].length <= 4096) {
        respond(
          200,
          "Spotify has returned your approval. You may close this tab and return to Nothing Music.",
        );
        finish(undefined, codes[0]);
      } else {
        respond(
          400,
          "Spotify returned an incomplete sign-in response. Return to Nothing Music and try again.",
        );
        finish(new Error("Incomplete Spotify sign-in response."));
      }
    },
  );
  server.keepAliveTimeout = 1000;
  function cancel() {
    finish(new Error("Spotify sign-in cancelled."));
  }
  const timer = setTimeout(
    () => finish(new Error("Spotify sign-in timed out. Try again.")),
    timeoutMs,
  );
  timer.unref();
  function finish(error?: Error, code?: string) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    server.close();
    if (error) reject(error);
    else resolve(code!);
  }
  try {
    await new Promise<void>((ok, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", () => {
        server.removeListener("error", fail);
        ok();
      });
    });
  } catch (error) {
    finish(new Error("Could not start the local Spotify sign-in callback."));
    throw error;
  }
  authority = "127.0.0.1:" + (server.address() as AddressInfo).port;
  server.on("error", () =>
    finish(new Error("The local Spotify listener stopped.")),
  );
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  return { redirect: "http://" + authority + spotifyRedirectPath, result };
}
