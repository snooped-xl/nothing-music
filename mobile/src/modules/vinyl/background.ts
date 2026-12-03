// SPDX-License-Identifier: AGPL-3.0-only

import type { PreferenceStore } from "~/stores/Preference/constants";
import { isVinylBackground } from "~/modules/vinyl-visuals";
import type { VinylBackground } from "~/modules/vinyl-visuals";

export function selectPlayerBackground(
  state: PreferenceStore,
): VinylBackground {
  if (
    state.nowPlayingDesign === "vinyl" &&
    isVinylBackground(state.vinylBackground)
  ) {
    return state.vinylBackground;
  }
  return state.atmosphereEffect ? "atmosphere" : "none";
}
