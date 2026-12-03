// SPDX-License-Identifier: AGPL-3.0-only
const origin = "music-app://spotify-player";

/** The SDK frame receives a short-lived bearer token. Local-library IPC is available only to the separate main frame. */
export async function spotifySdkResponse(
  request: Request,
  asset: (file: string) => Promise<Response>,
  accessToken: () => Promise<string>,
): Promise<Response> {
  const path = request.url.slice(origin.length);
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
  };
  if (
    request.method === "GET" &&
    (path === "/index.html" || path === "/spotify-player.js")
  ) {
    const html = path === "/index.html";
    const source = await asset(
      html ? "spotify-player.html" : "spotify-player.js",
    );
    return new Response(source.body, {
      status: source.status,
      headers: {
        ...headers,
        "Content-Type": html
          ? "text/html; charset=UTF-8"
          : "text/javascript; charset=UTF-8",
        "Content-Security-Policy":
          "frame-ancestors music-app://player; base-uri 'none'; object-src 'none'",
      },
    });
  }
  if (request.method !== "POST" || path !== "/token")
    return new Response(null, { status: 404, headers });
  const sender = request.headers.get("origin");
  const sameOrigin = sender
    ? sender === origin
    : [origin + "/index.html", origin + "/"].includes(
        request.referrer || request.headers.get("referer") || "",
      );
  if (
    !sameOrigin ||
    request.headers.get("x-nothing-playback") !== "1" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new Response(null, { status: 403, headers });
  }
  try {
    const token = await accessToken();
    return Response.json({ token }, { headers });
  } catch {
    return new Response(null, { status: 401, headers });
  }
}
