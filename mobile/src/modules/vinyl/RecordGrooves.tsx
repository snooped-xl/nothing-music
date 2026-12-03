// SPDX-License-Identifier: AGPL-3.0-only
import { useIsFocused } from "@react-navigation/native";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";

import { useInForeground } from "~/stores/ListenerState";
import {
  usePlaybackFade,
  usePlaybackLight,
  usePlaybackPigments,
  usePlaybackReducedMotion,
} from "~/modules/customization/theme/PlaybackTheme";
import { GROOVE_STOPS, VINYL_GROOVES } from "~/modules/vinyl-visuals/grooves";

const turn = {
  from: { transform: [{ rotate: "0deg" }] },
  to: { transform: [{ rotate: "360deg" }] },
} as const;

export function RecordGrooves({ size }: { size: number }) {
  const visible = useIsFocused();
  const foreground = useInForeground();
  const { playing } = usePlaybackLight();
  const fade = usePlaybackFade();
  const palette = usePlaybackPigments();
  const reduced = usePlaybackReducedMotion();
  const inks = [palette.primary, palette.secondary, palette.tertiary];
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, fade]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {VINYL_GROOVES.map(
        ({ radius, period, phase, direction, inks: order }) => {
          const stops = [order[0], order[1], order[2], order[0]];
          return (
            <Animated.View
              key={radius}
              style={[
                StyleSheet.absoluteFill,
                {
                  animationName: reduced ? undefined : turn,
                  animationTimingFunction: "linear",
                  animationIterationCount: "infinite",
                  animationDuration: period,
                  animationDirection: direction < 0 ? "reverse" : "normal",
                  animationPlayState:
                    playing && visible && foreground ? "running" : "paused",
                },
              ]}
            >
              <Svg width={size} height={size} viewBox="0 0 768 768">
                <Defs>
                  <LinearGradient
                    id="ink"
                    gradientUnits="userSpaceOnUse"
                    x1={384 - radius}
                    x2={384 + radius}
                    y1={384}
                    y2={384}
                  >
                    {GROOVE_STOPS.map((offset, i) => (
                      <Stop
                        key={offset}
                        offset={offset}
                        stopColor={inks[stops[i]!]}
                      />
                    ))}
                  </LinearGradient>
                </Defs>
                <Circle
                  cx={384}
                  cy={384}
                  r={radius}
                  rotation={phase}
                  origin="384,384"
                  stroke="url(#ink)"
                  strokeWidth={4}
                  opacity={0.8}
                  fill="none"
                />
              </Svg>
            </Animated.View>
          );
        },
      )}
    </Animated.View>
  );
}
