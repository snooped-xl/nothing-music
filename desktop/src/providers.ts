// SPDX-License-Identifier: AGPL-3.0-only
import type { Track } from "./types";
export type Provider = {
  name: string;
  endpoint: string;
  field: string;
  headers: string;
};
export async function fetchLyric(
  provider: Provider,
  t: Track,
): Promise<string> {
  if (typeof provider?.endpoint !== "string")
    throw Error("Choose a lyrics provider.");
  const subs: Record<string, string> = {
    name: t.title,
    artistName: t.artist,
    albumName: t.album,
    duration: String(Math.round(t.duration ?? 0)),
  };
  const url = new URL(
    provider.endpoint.replace(
      /%(name|artistName|albumName|duration)%/g,
      (_, key) => encodeURIComponent(subs[key]),
    ),
  );
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Use an HTTPS lyrics endpoint.");
  const headers = new Headers();
  for (const line of (provider.headers ?? "").split("\n").filter(Boolean)) {
    const n = line.indexOf(":");
    if (n < 1) throw Error("Use Name: value for each header.");
    headers.set(line.slice(0, n).trim(), line.slice(n + 1).trim());
  }
  const response = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    headers,
    redirect: "error",
  });
  if (!response.ok)
    throw Error("Lyrics provider returned HTTP " + response.status + ".");
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0,
    body = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw Error("Lyrics response is too large.");
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (!provider.field) return body;
  let value = JSON.parse(body);
  for (const key of provider.field.split(".").filter(Boolean)) {
    if (Array.isArray(value)) value = value[0];
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key))
      return "";
    value = value[key];
  }
  return typeof value === "string" ? value : "";
}
