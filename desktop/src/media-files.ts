// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { readFile, writeFile, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { dialog, type BrowserWindow } from "electron";
import { parseFile } from "music-metadata";
import { thumbnail, writePng } from "./artwork";
import { libraryArtwork } from "./library-artwork";
import type { DesktopLibrary } from "./library";

export function mediaFiles(
  library: DesktopLibrary,
  profile: string,
  window: () => BrowserWindow,
) {
  const artwork = join(profile, "artwork");
  const reader = libraryArtwork(library, profile);
  const get = (key: string) =>
    library.db.prepare("SELECT value FROM presentation WHERE key=?").get(key)
      ?.value as string | undefined;
  const set = (key: string, value: string) =>
    library.db
      .prepare("INSERT OR REPLACE INTO presentation VALUES (?,?)")
      .run(key, value);
  async function smallFile(path: string, limit: number) {
    const entry = await stat(path).catch(() => undefined);
    if (entry?.isFile() && entry.size <= limit) return readFile(path);
  }
  return {
    cover: reader.read,
    clearMissing: reader.rescan,
    async pickArt(key: string) {
      const { filePaths } = await dialog.showOpenDialog(window(), {
        properties: ["openFile"],
        filters: [
          {
            name: "Artwork",
            extensions: [
              "bmp",
              "png",
              "jpg",
              "jpeg",
              "webp",
              "gif",
              "avif",
              "tif",
              "tiff",
            ],
          },
        ],
      });
      if (!filePaths[0]) return false;
      const original = await smallFile(filePaths[0], 32 * 1024 * 1024);
      const bytes = original && (await thumbnail(original));
      if (!bytes) throw Error("Choose a supported image under 32 MB.");
      const name =
        createHash("sha256").update(bytes).digest("hex") + "-custom.png";
      await writePng(join(artwork, name), bytes);
      const target = key.startsWith("Albums:")
        ? (library.uniqueAlbumArtKey(key.slice("Albums:".length)) ??
          "group:" + key)
        : key;
      set("art:" + target, name);
      return true;
    },
    async lyrics(hash: string) {
      const override = get("lyrics:" + hash);
      if (override) return override;
      const local = await library.readableCopy(hash);
      if (!local) return "";
      const prefix = local.path.slice(0, -extname(local.path).length);
      for (const ext of [".lrc", ".ttml", ".txt"]) {
        const file = await smallFile(prefix + ext, 2 * 1024 * 1024);
        if (file) return file.toString("utf8");
      }
      const lyric = (
        await parseFile(local.path, { skipCovers: true }).catch(() => undefined)
      )?.common.lyrics?.[0];
      return (
        lyric?.text ||
        (lyric?.syncText ?? [])
          .map((line) => {
            const ms = line.timestamp;
            if (ms === undefined || lyric?.timeStampFormat !== 2)
              return line.text;
            return (
              "[" +
              Math.floor(ms / 60000) +
              ":" +
              ((ms % 60000) / 1000).toFixed(3).padStart(6, "0") +
              "]" +
              line.text
            );
          })
          .join("\n")
      );
    },
    setLyrics(hash: string, text: string) {
      if (text.length > 2 * 1024 * 1024) throw Error("Lyrics are too long.");
      set("lyrics:" + hash, text);
    },
    async pickLyrics() {
      const { filePaths } = await dialog.showOpenDialog(window(), {
        properties: ["openFile"],
        filters: [{ name: "Lyrics", extensions: ["lrc", "ttml", "txt"] }],
      });
      return filePaths[0]
        ? (await smallFile(filePaths[0], 2 * 1024 * 1024))?.toString("utf8")
        : undefined;
    },
    async exportList(name: string, ids: string[]) {
      const tracks = new Map(library.view().tracks.map((t) => [t.id, t]));
      const out = await dialog.showSaveDialog(window(), {
        defaultPath: basename(name.replaceAll("/", "-")) + ".m3u8",
        filters: [{ name: "M3U playlist", extensions: ["m3u8", "m3u"] }],
      });
      if (out.canceled || !out.filePath) return;
      const lines = ids
        .map((id) => tracks.get(id)?.path)
        .filter((p): p is string => !!p && !/[\r\n]/.test(p));
      await writeFile(out.filePath, "#EXTM3U\n" + lines.join("\n") + "\n");
    },
    async importList() {
      const { filePaths } = await dialog.showOpenDialog(window(), {
        properties: ["openFile"],
        filters: [{ name: "M3U playlist", extensions: ["m3u", "m3u8"] }],
      });
      const file = filePaths[0];
      if (!file) return;
      const content = await smallFile(file, 8 * 1024 * 1024);
      if (!content) throw Error("Choose a playlist under 8 MB.");
      const rows = library.view().tracks.filter((t) => t.path);
      const { resolve } = await import("node:path");
      const { fileURLToPath } = await import("node:url");
      const matched = new Set<string>();
      let missing = 0;
      for (const raw of content.toString("utf8").split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const path = line.startsWith("file://")
          ? fileURLToPath(line)
          : resolve(dirname(file), line);
        const exact = rows.find((t) => t.path === path);
        const names = rows.filter((t) => t.filename === basename(path));
        const track = exact ?? (names.length === 1 ? names[0] : undefined);
        if (track) matched.add(track.id);
        else missing++;
      }
      if (!matched.size)
        throw Error("Scan the playlist’s music folders first.");
      const before = new Set(Object.keys(library.state.library.playlists));
      library.edit("create-playlist", basename(file, extname(file)));
      const id = Object.keys(library.state.library.playlists).find(
        (k) => !before.has(k),
      )!;
      for (const track of matched) library.edit("playlist-track", id, track);
      return { id, missing };
    },
  };
}
