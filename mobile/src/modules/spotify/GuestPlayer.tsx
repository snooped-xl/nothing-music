// SPDX-License-Identifier: AGPL-3.0-only
import { useIsFocused } from "@react-navigation/native";
import Storage from "expo-sqlite/kv-store";
import { useEffect, useState } from "react";
import { AppState, Keyboard, ScrollView, View } from "react-native";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import { TextInput } from "~/components/next/base/input";
import { IconButton } from "~/components/next/base/button-icon";
import { parseSpotifyLink, readSpotifyPins } from "./core";
import {
  FEATURED_SPOTIFY_PLAYLIST,
  FEATURED_SPOTIFY_PLAYLISTS,
  spotifyEmbedUrl,
} from "./public-player";
import PublicEmbed from "./PublicEmbed";

function savedLinks() {
  try {
    return readSpotifyPins(
      JSON.parse(Storage.getItemSync("music::spotify-shortcuts") ?? "[]"),
    );
  } catch {
    return [];
  }
}

export function GuestPlayer() {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(
    AppState.currentState !== "background",
  );
  const [item, setItem] = useState(FEATURED_SPOTIFY_PLAYLIST);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [pins] = useState(savedLinks);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) =>
      setForeground(s === "active"),
    );
    return () => sub.remove();
  }, []);
  function load(input: string, title?: string) {
    const next = parseSpotifyLink(input);
    if (!next) {
      setError(
        "Paste a Spotify track, album, artist, playlist, show or episode link.",
      );
      return;
    }
    setError("");
    setLink("");
    Keyboard.dismiss();
    setItem({ url: next.url, title: title ?? "Spotify " + next.kind });
  }
  const embed = spotifyEmbedUrl(item.url);
  return (
    <View className="gap-3">
      <Text bold accessibilityRole="header">
        {item.title}
      </Text>
      {focused && foreground && embed ? (
        <PublicEmbed key={embed} url={embed} height={352} />
      ) : null}
      <Text muted size="sm">
        Play public Spotify links here. The player may offer a preview depending
        on the track and account.
      </Text>
      <TextInput.Pill
        value={link}
        onChangeText={setLink}
        accessibilityLabel="Spotify share link"
        placeholder="Paste a Spotify share link"
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="go"
        onSubmitEditing={() => load(link)}
        TrailingActions={
          <IconButton
            disabled={!link.trim()}
            accessibilityLabel="Load Spotify player"
            icon="play-arrow-filled"
            onPress={() => load(link)}
          />
        }
      />
      {error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null}
      <Text bold>Explore playlists</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2"
      >
        {FEATURED_SPOTIFY_PLAYLISTS.map((list) => (
          <Button
            key={list.url}
            intent={item.url === list.url ? "secondary" : "muted"}
            accessibilityState={{ selected: item.url === list.url }}
            className="rounded-full px-3 py-2"
            onPress={() => load(list.url, list.title)}
          >
            <Text
              size="sm"
              intent={item.url === list.url ? "secondary" : "unset"}
            >
              {list.title}
            </Text>
          </Button>
        ))}
      </ScrollView>
      {pins.length > 0 && (
        <>
          <Text bold>Pinned shortcuts</Text>
          <View className="flex-row flex-wrap gap-2">
            {pins.map((pin) => (
              <Button
                key={pin.url}
                className="rounded-full px-3 py-2"
                onPress={() => load(pin.url, pin.title)}
              >
                <Text size="sm">{pin.title}</Text>
              </Button>
            ))}
          </View>
        </>
      )}
    </View>
  );
}
