// SPDX-License-Identifier: AGPL-3.0-only
import { colord } from "colord";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { TurboModuleRegistry, type TurboModule } from "react-native";
import { createPalette } from "react-native-material-palette";

import { getImageUri } from "~/lib/file-system";
import {
  coverPaletteCache,
  vinylPaletteFromPixels,
  vinylPaletteFromSwatches,
  type VinylPalette,
} from "~/modules/vinyl-visuals/palette";

interface CoverReader extends TurboModule {
  sampleCover(uri: string): Promise<number[] | null>;
}

const cache = coverPaletteCache();

export function vinylCoverUri(artwork: string | null) {
  if (!artwork) return null;
  return /^(?:file|content|https?):\/\//i.test(artwork)
    ? artwork
    : getImageUri(artwork);
}

async function decodeCover(uri: string): Promise<VinylPalette | undefined> {
  const reader = TurboModuleRegistry.get<CoverReader>("NothingVinylSignal");
  try {
    let local = uri;
    if (reader?.sampleCover && /^https?:\/\//i.test(uri)) {
      let path = await Image.getCachePathAsync(uri);
      if (!path && (await Image.prefetch(uri, "disk")))
        path = await Image.getCachePathAsync(uri);
      if (path) local = path.startsWith("file://") ? path : "file://" + path;
    }
    if (reader?.sampleCover && /^(?:file|content):\/\//i.test(local)) {
      const pixels = await reader.sampleCover(local);
      if (pixels?.length) {
        const rgba = new Uint8Array(pixels.length * 4);
        for (const [i, pixel] of pixels.entries()) {
          rgba[i * 4] = pixel >>> 16;
          rgba[i * 4 + 1] = pixel >>> 8;
          rgba[i * 4 + 2] = pixel;
          rgba[i * 4 + 3] = pixel >>> 24;
        }
        return vinylPaletteFromPixels(rgba);
      }
    }
  } catch {
    // The existing Fresco decoder also supports some formats unavailable to BitmapFactory.
  }

  const sampled = await createPalette({ uri });
  const unique = new Map<
    string,
    { r: number; g: number; b: number; weight: number }
  >();
  for (const swatch of Object.values(sampled)) {
    if (!swatch?.population) continue;
    const value = colord(swatch.color);
    if (!value.isValid()) continue;
    const { r, g, b } = value.toRgb();
    unique.set(value.toHex(), { r, g, b, weight: swatch.population });
  }
  return unique.size
    ? vinylPaletteFromSwatches([...unique.values()])
    : undefined;
}

export function useVinylCoverSample(artwork: string | null) {
  const uri = vinylCoverUri(artwork);
  const [result, setResult] = useState<{
    uri: string;
    palette: VinylPalette | undefined;
  } | null>(null);
  useEffect(() => {
    if (!uri || cache.peek(uri)) return;
    let current = true;
    // Coalesce transient selections when skipping rapidly through the queue.
    const timer = setTimeout(() => {
      void cache
        .read(uri, () => decodeCover(uri))
        .then((palette) => {
          if (current) setResult({ uri, palette });
        });
    }, 40);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [uri]);
  const palette =
    (uri && cache.peek(uri)) ||
    (result?.uri === uri ? result?.palette : undefined);
  return { palette, pending: !!uri && !palette && result?.uri !== uri };
}

export function useVinylCoverPalette(artwork: string | null) {
  return useVinylCoverSample(artwork).palette;
}
