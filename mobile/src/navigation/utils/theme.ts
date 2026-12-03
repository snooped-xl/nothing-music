// SPDX-License-Identifier: AGPL-3.0-only
import { DefaultTheme, type Theme } from "@react-navigation/native";
import { useMemo } from "react";
import { usePlaybackTheme } from "~/modules/customization/theme/PlaybackTheme";

export function useNavigationTheme(): Theme {
  const t = usePlaybackTheme();
  return useMemo(
    () => ({
      dark: true,
      fonts: DefaultTheme.fonts,
      colors: {
        primary: t.primary,
        background: t.surface,
        card: t.surfaceDim,
        text: t.onSurface,
        border: t.outlineVariant,
        notification: t.primary,
      },
    }),
    [t],
  );
}
