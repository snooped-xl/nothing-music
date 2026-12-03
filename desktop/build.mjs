import { cp, mkdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("dist", { recursive: true });
await Promise.all([
  build({
    entryPoints: ["src/main.ts", "src/preload.ts"],
    bundle: true,
    outdir: "dist",
    outExtension: { ".js": ".cjs" },
    platform: "node",
    packages: "external",
    target: "node24",
    define: {
      "process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID": JSON.stringify(
        process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID || "",
      ),
    },
  }),
  build({
    entryPoints: ["src/renderer.tsx", "src/spotify-player.ts"],
    bundle: true,
    outdir: "dist",
    platform: "browser",
    external: ["/fonts/*", "/custom-font"],
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID": JSON.stringify(
        process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID || "",
      ),
    },
  }),
  cp("../mobile/assets/fonts", "dist/fonts", { recursive: true }),
  cp("../mobile/assets/icons/app-icons", "dist/icons", { recursive: true }),
  cp("../mobile/src/modules/i18n/translations", "dist/translations", {
    recursive: true,
  }),
  cp("../mobile/src/resources/images/music-glyph.png", "dist/music-glyph.png"),
  cp("../mobile/assets/dark/icon.png", "dist/app-icon.png"),
  cp(
    new URL(import.meta.resolve("@soundtouchjs/audio-worklet/processor")),
    "dist/pitch-processor.js",
  ),
  writeFile("dist/legacy.html", "<!doctype html><title>Nothing Music</title>"),
  cp("src/spotify-player.html", "dist/spotify-player.html"),
  cp("src/index.html", "dist/index.html"),
]);
