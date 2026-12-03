// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { usePlaybackStore } from "~/stores/Playback/store";
import { PlaybackControls } from "~/stores/Playback/actions";
import { usePreferenceStore } from "~/stores/Preference/store";

import { isSeekingAtom } from "../helpers/Seekbar.context";
import { useVinylSeekbar } from "../helpers/useVinylSeekbar";

import { Pressable } from "~/components/Base/Pressable";
import { MediaImage } from "~/components/next/blocks/media-image";
import { ImmersiveArtwork } from "~/modules/media/components/ImmersiveArtwork";
import { Vinyl } from "~/modules/media/components/Vinyl";
import { RecordGrooves } from "~/modules/vinyl/RecordGrooves";
import { usePlaybackReducedMotion } from "~/modules/customization/theme/PlaybackTheme";
import { PLAYBACK_FADE_IN_MS } from "~/modules/vinyl-visuals/playback-colours";

type ArtworkProps = {
  src: string | null;
  lyricReveal: SharedValue<number>;
  size: number;
  dimensions: { height: number; width: number };
};

/** Determines which artwork is rendered. */
export function ArtworkPicker(props: ArtworkProps) {
  const usedDesign = usePreferenceStore((s) => s.nowPlayingDesign);

  if (usedDesign === "plain") return <PlainArtwork {...props} />;
  else if (usedDesign === "vinyl") return <VinylSeekBar {...props} />;
  else if (usedDesign === "vinylOld") return <VinylLegacy {...props} />;
  else if (usedDesign === "immersive") return <Immersive {...props} />;
  return null;
}

/** Plain artwork design. */
function PlainArtwork(props: ArtworkProps) {
  const { t } = useTranslation();
  const isPlaying = usePlaybackStore((s) => s.isPlaying);
  const enableTapGesture = usePreferenceStore(
    (s) => s.nowPlayingArtworkControls,
  );

  if (!enableTapGesture) return <MediaImage {...props} />;
  return (
    <Pressable
      accessibilityLabel={t(`term.${isPlaying ? "pause" : "play"}`)}
      onPress={() => PlaybackControls.playToggle()}
    >
      <MediaImage {...props} />
    </Pressable>
  );
}

/** Seekbar variant that uses the vinyl artwork. */
function VinylSeekBar(props: ArtworkProps) {
  const isSeeking = useAtomValue(isSeekingAtom);
  const reduced = usePlaybackReducedMotion();
  const enableTapGesture = usePreferenceStore(
    (s) => s.nowPlayingArtworkControls,
  );
  const { seekGesture, vinylStyle } = useVinylSeekbar(props.size);

  return (
    <GestureDetector gesture={seekGesture}>
      <View
        collapsable={false}
        style={{ width: props.size, height: props.size }}
      >
        <Animated.View style={vinylStyle}>
          <Vinyl
            crossfade={reduced ? 0 : PLAYBACK_FADE_IN_MS}
            onPress={
              !isSeeking && enableTapGesture
                ? PlaybackControls.playToggle
                : undefined
            }
            {...props}
          />
        </Animated.View>
        <RecordGrooves size={props.size} />
      </View>
    </GestureDetector>
  );
}

/** Similar artwork design seen in v1, but with the new features. */
function VinylLegacy(props: ArtworkProps) {
  const insets = useSafeAreaInsets();
  const alternativeLayout =
    props.dimensions.width > props.dimensions.height * 1.5;

  const coverPosition = useSharedValue(0);
  const coverStyle = useAnimatedStyle(() => {
    const remaining = 1 - props.lyricReveal.get();
    return {
      opacity: remaining,
      transform: alternativeLayout
        ? [{ translateX: (coverPosition.get() * remaining) / 2 }]
        : [{ translateY: coverPosition.get() * remaining }],
    };
  });
  const vinylStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: alternativeLayout
          ? (-coverPosition.get() * (1 - props.lyricReveal.get())) / 2
          : 0,
      },
    ],
  }));

  return (
    <View
      onLayout={() =>
        coverPosition.set(
          withDelay(
            50,
            withTiming(
              alternativeLayout
                ? -props.size / 2
                : //? Calculations to prevent artwork from going beyound status bar.
                  Math.max(
                    -(props.dimensions.height + insets.top - props.size),
                    -props.size / 2,
                  ),
              { duration: 500 },
            ),
          ),
        )
      }
      style={{ maxHeight: props.size * 1.5, marginTop: -insets.top }}
      className="relative flex-1 justify-end"
    >
      <Animated.View style={vinylStyle}>
        <VinylSeekBar {...props} />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={coverStyle}
        className="absolute bottom-0 left-0 z-10"
      >
        <MediaImage {...props} />
      </Animated.View>
    </View>
  );
}

function Immersive(props: ArtworkProps) {
  const enableTapGesture = usePreferenceStore(
    (s) => s.nowPlayingArtworkControls,
  );
  return (
    <ImmersiveArtwork
      onPress={enableTapGesture ? PlaybackControls.playToggle : undefined}
      source={props.src}
      dimensions={props.dimensions}
    />
  );
}
