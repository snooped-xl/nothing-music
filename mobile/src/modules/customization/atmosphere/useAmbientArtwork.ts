// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import {
  usePlaybackFade,
  usePlaybackReducedMotion,
} from "~/modules/customization/theme/PlaybackTheme";
import { PLAYBACK_FADE_IN_MS } from "~/modules/vinyl-visuals/playback-colours";

/** Keep the last drawable mounted while a missing or paused sleeve fades out. */
export function useAmbientArtwork(uri: string | null) {
  const [retained, setRetained] = useState(uri);
  const [failed, setFailed] = useState<string | null>(null);
  const fade = usePlaybackFade(!!uri && uri !== failed);
  const reduced = usePlaybackReducedMotion();
  useEffect(() => {
    if (uri) setRetained(uri);
  }, [uri]);
  return {
    fade,
    image: {
      source: uri ?? retained,
      transition: reduced ? 0 : PLAYBACK_FADE_IN_MS,
      onDisplay: () => setFailed(null),
      onError: () => setFailed(uri),
    },
  };
}
