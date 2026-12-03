// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAmbientArtwork } from "~/modules/customization/atmosphere/useAmbientArtwork";
import { useColor } from "~/modules/customization/theme/hooks";
import { useLyricStore } from "~/modules/lyric/core/store";
import { withAlpha } from "~/utils/color";
import { vinylCoverUri } from "~/modules/vinyl/cover-palette";

const FADE_START = 0.45;

export function ImmersiveArtwork(props: {
  onPress?: () => Promise<void> | void;
  source: string | null;
  dimensions: { height: number; width: number };
}) {
  const { top } = useSafeAreaInsets();
  const { image, fade } = useAmbientArtwork(vinylCoverUri(props.source));
  const surface = useColor(undefined, "surface");
  const showLyrics = useLyricStore((s) => s.visible);
  const { height, width } = props.dimensions;
  const artHeight = height + 96;
  const fadeStart = height > 128 ? FADE_START : 0;
  const fadeEnd = showLyrics ? height / artHeight : 1;
  if (!image.source) return null;
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[{ top: -top, width, height: artHeight }, fade]}
      className="absolute start-0"
    >
      <Pressable
        accessible={false}
        onPress={props.onPress}
        style={StyleSheet.absoluteFill}
      >
        <Image {...image} contentFit="cover" style={StyleSheet.absoluteFill} />
        <LinearGradient
          pointerEvents="none"
          colors={[
            withAlpha(surface, 0),
            withAlpha(surface, 0),
            surface,
            surface,
          ]}
          locations={[0, fadeStart, fadeEnd, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Pressable>
    </Animated.View>
  );
}
