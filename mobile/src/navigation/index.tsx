// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { restoreSpotifySession } from "~/modules/spotify/session";
import { Navigation } from "./routes";
import { linking } from "./utils/linking";
import { navigationRef } from "./utils/router";
import { useNavigationTheme } from "./utils/theme";

export default function NavigationContainer() {
  const theme = useNavigationTheme();
  return (
    <Navigation
      ref={navigationRef}
      theme={theme}
      linking={linking}
      onReady={() => {
        void restoreSpotifySession().then((recovered) => {
          if (recovered && navigationRef.isReady())
            navigationRef.navigate("HomeScreens", { screen: "Spotify" });
        });
      }}
    />
  );
}
