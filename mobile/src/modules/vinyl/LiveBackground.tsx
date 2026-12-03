// SPDX-License-Identifier: AGPL-3.0-only

import { useIsFocused } from "@react-navigation/native";
import { Image } from "expo-image";
import { memo, useLayoutEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useLyricStore } from "~/modules/lyric/core/store";

import { usePlaybackStore } from "~/stores/Playback/store";
import {
  usePlaybackFade,
  usePlaybackPigments,
  usePlaybackReducedMotion,
} from "~/modules/customization/theme/PlaybackTheme";
import type { VinylBackground, VinylFrame } from "~/modules/vinyl-visuals";
import { VinylScene } from "~/modules/vinyl-visuals/Scene.native";
import { useVinylSpectrum } from "./useVinylSpectrum";
import { vinylCoverUri } from "./cover-palette";
import { useAmbientArtwork } from "~/modules/customization/atmosphere/useAmbientArtwork";

export type DiscGeometry = { cx: number; cy: number; radius: number };
type StageProps = DiscGeometry & {
  mode: VinylBackground;
  width: number;
  height: number;
  artwork: string | null;
};

export function LiveBackground(props: StageProps) {
  const focused = useIsFocused();
  const playing = usePlaybackStore((s) => s.isPlaying);
  const reducedMotion = usePlaybackReducedMotion();
  const sample = useVinylSpectrum(
    focused && playing && !reducedMotion,
    props.mode === "spectrum",
  );
  return <SceneLayer {...props} {...sample} />;
}

const SceneLayer = memo(function SceneLayer({
  artwork,
  frame,
  time,
  ...stage
}: StageProps & { frame: VinylFrame; time: number }) {
  const palette = usePlaybackPigments();
  const fade = usePlaybackFade();
  const cover = stage.mode === "drift" ? vinylCoverUri(artwork) : null;
  const ambient = useAmbientArtwork(cover);
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, fade]}
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      {stage.mode === "drift" && ambient.image.source && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            ambient.fade,
            {
              backgroundColor: palette.background,
              transform: [
                { translateX: Math.sin(time * 0.22) * 5 },
                { translateY: Math.cos(time * 0.16) * 5 },
                { scale: 1.12 + frame.bass * 0.025 },
              ],
            },
          ]}
        >
          <Image
            {...ambient.image}
            contentFit="cover"
            blurRadius={28}
            style={[StyleSheet.absoluteFill, { opacity: 0.48 }]}
          />
        </Animated.View>
      )}
      <VinylScene {...stage} palette={palette} frame={frame} time={time} />
      {stage.mode === "spectrum" && (
        <SpectrumLyricTint colour={palette.background} />
      )}
    </Animated.View>
  );
});

/** Blend the LEDs into this sleeve's field behind the lyrics. The disc and type are above this layer. */
const SpectrumLyricTint = memo(function SpectrumLyricTint({
  colour,
}: {
  colour: string;
}) {
  const visible = useLyricStore((s) => s.visible);
  const reduced = usePlaybackReducedMotion();
  const target = visible ? 0.55 : 0;
  const tint = useSharedValue(target);
  useLayoutEffect(() => {
    tint.set(
      reduced
        ? target
        : withTiming(target, {
            duration: 430,
            easing: Easing.inOut(Easing.cubic),
          }),
    );
  }, [target, reduced, tint]);
  const style = useAnimatedStyle(() => ({ opacity: tint.get() }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colour }, style]}
    />
  );
});
