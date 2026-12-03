// SPDX-License-Identifier: AGPL-3.0-only
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";
import { usePlaybackGradient } from "./PlaybackTheme";

/** A native gradient behind the route. It receives colour updates only on playback or sleeve transitions. */
export function PlaybackGradient() {
  const colours = usePlaybackGradient();
  return (
    <LinearGradient
      colors={colours}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0.86 }}
      locations={[0, 0.55, 1]}
      pointerEvents="none"
      accessible={false}
      style={StyleSheet.absoluteFill}
    />
  );
}
