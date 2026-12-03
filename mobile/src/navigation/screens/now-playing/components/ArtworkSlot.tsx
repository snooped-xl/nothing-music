// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LayoutRectangle, ViewInstance } from "react-native";
import { View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { usePreferenceStore } from "~/stores/Preference/store";
import { useLyricStore } from "~/modules/lyric/core/store";
import { usePlaybackReducedMotion } from "~/modules/customization/theme/PlaybackTheme";
import type { DiscGeometry } from "~/modules/vinyl/LiveBackground";
import { LyricsOverlay } from "~/modules/lyric/components/LyricsOverlay";
import { lyricLayout } from "../helpers/lyricLayout";
import { ArtworkPicker } from "./Artwork";

const REVEAL_MS = 430;

export function ArtworkSlot(props: {
  artwork: string | null;
  trackId: string;
  sceneRoot?: React.RefObject<ViewInstance | null>;
  onMeasureDisc: (geometry: DiscGeometry) => void;
}) {
  const showLyrics = useLyricStore((s) => s.visible);
  const reduced = usePlaybackReducedMotion();
  const immersive = usePreferenceStore(
    (s) => s.nowPlayingDesign === "immersive",
  );
  const slot = useRef<ViewInstance>(null);
  const [bounds, setBounds] = useState<LayoutRectangle>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });
  const [keepLyrics, setKeepLyrics] = useState(showLyrics);
  const { fontScale } = useWindowDimensions();
  const { sceneRoot, onMeasureDisc } = props;
  const side = Math.min(bounds.width, bounds.height);
  const diameter = sceneRoot ? side * 0.64 : Math.max(0, side - 32);
  const { seam, lyricWidth, shift, scale } = lyricLayout(
    bounds.width,
    immersive ? bounds.width : diameter,
    fontScale,
  );
  const origin = useSharedValue<{ x: number; y: number } | null>(null);
  const reveal = useSharedValue(showLyrics ? 1 : 0);

  useLayoutEffect(() => {
    const stage = sceneRoot?.current;
    origin.set(null);
    if (!stage || diameter <= 0) return;
    let live = true;
    slot.current?.measureLayout(stage, (x, y, width, height) => {
      if (live) origin.set({ x: x + width / 2, y: y + height / 2 });
    });
    return () => {
      live = false;
    };
  }, [origin, sceneRoot, diameter, bounds]);

  useLayoutEffect(() => {
    const end = showLyrics ? 1 : 0;
    reveal.set(
      reduced
        ? end
        : withTiming(end, {
            duration: REVEAL_MS,
            easing: Easing.inOut(Easing.cubic),
          }),
    );
  }, [showLyrics, reduced, reveal]);

  useEffect(() => {
    if (showLyrics || reduced) {
      setKeepLyrics(showLyrics);
      return;
    }
    const timer = setTimeout(() => setKeepLyrics(false), REVEAL_MS + 32);
    return () => clearTimeout(timer);
  }, [showLyrics, reduced]);

  // Keep the visualiser anchored to the real disc throughout the slide. Quantise only the
  // background geometry; the record and text themselves animate at the display refresh rate.
  useAnimatedReaction(
    () => {
      const centre = origin.get();
      if (!centre) return null;
      const t = Math.round(reveal.get() * 18) / 18;
      return {
        cx: centre.x + t * shift,
        cy: centre.y,
        radius: (diameter * (1 + t * (scale - 1))) / 2,
      };
    },
    (next, previous) => {
      if (
        next &&
        (previous?.cx !== next.cx ||
          previous.cy !== next.cy ||
          previous.radius !== next.radius)
      ) {
        scheduleOnRN(onMeasureDisc, next);
      }
    },
    [diameter, shift, scale, onMeasureDisc],
  );
  const recordMotion = useAnimatedStyle(() => ({
    transform: [
      { translateX: reveal.get() * shift },
      { scale: 1 + reveal.get() * (scale - 1) },
    ],
  }));
  const lyricMotion = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, (reveal.get() - 0.14) / 0.7)),
    transform: [
      { translateX: -(1 - reveal.get()) * Math.min(104, lyricWidth * 0.36) },
    ],
  }));

  return (
    <View
      ref={slot}
      collapsable={false}
      style={{ overflow: showLyrics || keepLyrics ? "hidden" : "visible" }}
      className="flex-1 self-stretch"
      onLayout={({ nativeEvent }) => setBounds(nativeEvent.layout)}
    >
      {(showLyrics || keepLyrics) && lyricWidth > 0 && (
        <View
          pointerEvents={showLyrics ? "auto" : "none"}
          accessibilityElementsHidden={!showLyrics}
          importantForAccessibility={
            showLyrics ? "auto" : "no-hide-descendants"
          }
          style={{
            position: "absolute",
            left: seam,
            right: 0,
            top: 0,
            bottom: 0,
            overflow: "hidden",
          }}
        >
          <Animated.View style={[{ flex: 1 }, lyricMotion]}>
            <LyricsOverlay
              height={bounds.height}
              width={lyricWidth}
              trackId={props.trackId}
            />
          </Animated.View>
        </View>
      )}
      <Animated.View
        pointerEvents="box-none"
        style={recordMotion}
        className="flex-1 items-center justify-center"
      >
        <ArtworkPicker
          lyricReveal={reveal}
          src={props.artwork}
          size={diameter}
          dimensions={bounds}
        />
      </Animated.View>
    </View>
  );
}
