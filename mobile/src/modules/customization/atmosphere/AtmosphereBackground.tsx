// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only
import { Image } from "expo-image";
import { StyleSheet } from "react-native";
import Animated from "react-native-reanimated";

import { usePlaybackLight } from "~/modules/customization/theme/PlaybackTheme";
import { vinylCoverUri } from "~/modules/vinyl/cover-palette";
import { usePreferenceStore } from "~/stores/Preference/store";
import { AtmosphereSubtreeContext } from "./store";
import { useAmbientArtwork } from "./useAmbientArtwork";

export function AtmosphereBackground(props: {
  children: React.ReactNode;
  enabled?: boolean;
  scene?: boolean;
}) {
  const defaultEnabled = usePreferenceStore((s) => s.atmosphereEffect);
  const enabled = props.enabled ?? defaultEnabled;
  const { artwork } = usePlaybackLight();
  // Detail screens can show another sleeve in the foreground. The light follows playback.
  const { image, fade } = useAmbientArtwork(vinylCoverUri(artwork));
  return (
    <AtmosphereSubtreeContext
      value={!!(enabled && (props.scene || image.source))}
    >
      {enabled && !props.scene && image.source && (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, fade]}
        >
          <Image
            {...image}
            blurRadius={15}
            contentFit="cover"
            style={[StyleSheet.absoluteFill, { opacity: 0.52 }]}
          />
        </Animated.View>
      )}
      {props.children}
    </AtmosphereSubtreeContext>
  );
}
