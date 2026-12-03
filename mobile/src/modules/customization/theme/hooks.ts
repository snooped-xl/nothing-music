// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useCSSVariable } from "uniwind";

import { usePlaybackTheme } from "./PlaybackTheme";

import { isHexColor } from "~/utils/color";
import type { AppColor, ColorRole, HexColor } from "./core/constants";
export const useTheme = usePlaybackTheme;

/** Returns a singular color. */
export function useColor(
  wantedColor: AppColor | undefined,
  fallback: ColorRole,
) {
  // This represents a CSS color variable from either `wantedColor` or `fallback`.
  const themeColor = useCSSVariable(
    `--color-${isHexColor(wantedColor) ? fallback : wantedColor || fallback}`,
  ) as HexColor;
  return isHexColor(wantedColor) ? wantedColor : themeColor;
}
