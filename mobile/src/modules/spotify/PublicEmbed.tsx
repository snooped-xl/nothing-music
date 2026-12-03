// SPDX-License-Identifier: AGPL-3.0-only
import { requireNativeComponent, type ViewProps } from "react-native";

const SpotifyEmbed = requireNativeComponent<ViewProps & { url: string }>("NothingSpotifyEmbed");

export default function PublicEmbed({ url, height }: { url: string; height: number }) {
  return <SpotifyEmbed url={url} style={{ width: "100%", height }} />;
}
