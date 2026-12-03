// SPDX-License-Identifier: AGPL-3.0-only
import { createReadStream } from "node:fs";
import { extname } from "node:path";
import { Readable } from "node:stream";
const mime: Record<string, string> = {
  mp3: "audio/mpeg",
  mp4: "audio/mp4",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  m4p: "audio/mp4",
  m4r: "audio/mp4",
  alac: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  oga: "audio/ogg",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  wav: "audio/wav",
  webm: "audio/webm",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  wma: "audio/x-ms-wma",
  amr: "audio/amr",
  "3gp": "audio/3gpp",
  mka: "audio/x-matroska",
  ac3: "audio/ac3",
  au: "audio/basic",
  mid: "audio/midi",
  midi: "audio/midi",
};
export function audioResponse(
  request: Request,
  file: { path: string; hash: string; size: number },
) {
  const { path, hash, size } = file;
  const headers = new Headers({
    "Content-Type":
      mime[extname(path).slice(1).toLowerCase()] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    ETag: '"' + hash + '"',
    "Cache-Control": "private, no-cache",
  });
  let start = 0,
    end = size - 1,
    status = 200;
  const range = request.headers.get("Range"),
    condition = request.headers.get("If-Range");
  if (range && (!condition || condition === headers.get("ETag"))) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      const from = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
      const to =
        match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
      if (
        !Number.isSafeInteger(from) ||
        !Number.isSafeInteger(to) ||
        from > to ||
        from >= size
      ) {
        headers.set("Content-Range", "bytes */" + size);
        return new Response(null, { status: 416, headers });
      }
      start = from;
      end = to;
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    }
  }
  headers.set("Content-Length", String(end - start + 1));
  const stream =
    request.method === "HEAD" || size === 0
      ? null
      : (Readable.toWeb(
          createReadStream(path, { start, end, signal: request.signal }),
        ) as ReadableStream<Uint8Array>);
  return new Response(stream, { status, headers });
}
