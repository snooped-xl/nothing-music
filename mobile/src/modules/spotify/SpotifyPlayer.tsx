// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { Button } from "~/components/next/base/button";
import { Icon } from "~/components/next/base/icon";
import { IconButton } from "~/components/next/base/button-icon";
import { Text } from "~/components/next/base/typography";
import type { SpotifyDevice, SpotifyPlayback, SpotifyTrack } from "./api";
import PublicEmbed from "./PublicEmbed";
import { errorText, spotifyApi } from "./session";

export function Cover({
  uri,
  size = 50,
}: {
  uri: string | null;
  size?: number;
}) {
  return uri ? (
    <Image
      source={uri}
      contentFit="contain"
      style={{ width: size, height: size }}
    />
  ) : (
    <View
      className="items-center justify-center rounded-md bg-surfaceContainerHigh"
      style={{ width: size, height: size }}
    >
      <Icon name="music-note" size={Math.min(size * 0.45, 34)} />
    </View>
  );
}
const time = (ms: number) =>
  Math.floor(ms / 60000) +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");

export type Transport = "resume" | "pause" | "next" | "previous" | "seek";
type Control = (action: () => Promise<unknown>, starts?: boolean) => void;
type Props = {
  transport: (action: Transport, positionMs?: number) => void;
  embedded: string | null;
  openEmbedded: () => void;
  closeEmbedded: () => void;
  playback: SpotifyPlayback | null | undefined;
  devices: SpotifyDevice[];
  busy: boolean;
  focused: boolean;
  control: Control;
  refresh: () => void;
  deviceId?: string;
  deviceError?: string;
  scrollToDevices: boolean;
  showDevices: (show: boolean) => void;
  select: (id: string) => void;
  onTrack: (track: SpotifyTrack) => void;
};
export function SpotifyPlayer({
  playback,
  devices,
  busy,
  focused,
  control,
  refresh,
  deviceId,
  deviceError,
  scrollToDevices,
  showDevices,
  select,
  onTrack,
  transport,
  embedded,
  openEmbedded,
  closeEmbedded,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [width, setWidth] = useState(0);
  const track = playback?.track;
  const current = devices.find((d) => d.id === deviceId) ?? playback?.device;
  const queue = useQuery({
    queryKey: ["queue"],
    queryFn: () => spotifyApi("queue", undefined),
    enabled: focused && showQueue,
    staleTime: 3000,
  });
  const playable = !busy && !!current && !current.restricted;
  const toggle = () => {
    if (!current || current.restricted) {
      showDevices(true);
      return;
    }
    transport(playback?.playing ? "pause" : "resume");
  };
  const seek = (ms: number) =>
    transport(
      "seek",
      Math.round(Math.max(0, Math.min(track?.durationMs ?? 0, ms))),
    );
  const position = Math.min(track?.durationMs ?? 0, playback?.positionMs ?? 0);
  return (
    <View className="gap-2 rounded-2xl bg-surfaceContainer p-3">
      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={() => setExpanded(!expanded)}
          accessibilityLabel={
            expanded ? "Collapse Spotify player" : "Expand Spotify player"
          }
          accessibilityRole="button"
          className="min-w-0 flex-1 flex-row items-center gap-3"
        >
          <Cover uri={track?.cover ?? null} size={44} />
          <View className="min-w-0 flex-1">
            <Text bold size="sm" numberOfLines={1}>
              {track?.title ?? "Spotify Connect"}
            </Text>
            <Text muted numberOfLines={1}>
              {[track?.artist, current?.name].filter(Boolean).join(" · ") ||
                "Choose a playback device"}
            </Text>
          </View>
        </Pressable>
        <IconButton
          icon={playback?.playing ? "pause-filled" : "play-arrow-filled"}
          disabled={busy}
          onPress={toggle}
          accessibilityLabel={
            playback?.playing ? "Pause Spotify" : "Resume Spotify"
          }
        />
        <IconButton
          icon="skip-next-filled"
          disabled={!playable}
          onPress={() => transport("next")}
          accessibilityLabel="Next Spotify track"
        />
        <IconButton
          icon="volume-up-filled"
          accessibilityLabel="Spotify Connect devices"
          onPress={() => {
            showDevices(!scrollToDevices);
            refresh();
          }}
        />
      </View>
      {expanded && (
        <>
          <View className="flex-row items-center gap-2">
            <Text size="xs">{time(position)}</Text>
            <Pressable
              onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
              accessibilityRole="adjustable"
              accessibilityLabel="Seek Spotify track"
              accessibilityValue={{
                min: 0,
                max: track?.durationMs ?? 0,
                now: position,
                text: time(position),
              }}
              accessibilityActions={[
                { name: "increment" },
                { name: "decrement" },
              ]}
              onAccessibilityAction={(e) =>
                seek(
                  position +
                    (e.nativeEvent.actionName === "increment" ? 10000 : -10000),
                )
              }
              disabled={!playable || !track?.durationMs}
              onPress={(e) => {
                if (width && track)
                  seek((track.durationMs * e.nativeEvent.locationX) / width);
              }}
              className="h-10 flex-1 justify-center"
            >
              <View
                pointerEvents="none"
                className="h-1 overflow-hidden rounded-full bg-outlineVariant"
              >
                <View
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${track?.durationMs ? (position / track.durationMs) * 100 : 0}%`,
                  }}
                />
              </View>
            </Pressable>
            <Text size="xs">{time(track?.durationMs ?? 0)}</Text>
          </View>
          <View className="flex-row flex-wrap items-center gap-1">
            <IconButton
              icon="skip-previous-filled"
              disabled={!playable}
              onPress={() => transport("previous")}
              accessibilityLabel="Previous Spotify track"
            />
            <>
              <IconButton
                icon="shuffle"
                accessibilityState={{ selected: !!playback?.shuffle }}
                accessibilityLabel="Toggle Spotify shuffle"
                disabled={!playable}
                onPress={() =>
                  control(() =>
                    spotifyApi("shuffle", {
                      deviceId,
                      enabled: !playback?.shuffle,
                    }),
                  )
                }
              />
              <IconButton
                icon={playback?.repeat === "track" ? "repeat-one" : "repeat"}
                accessibilityState={{
                  selected: !!playback && playback.repeat !== "off",
                }}
                accessibilityLabel="Cycle Spotify repeat mode"
                disabled={!playable}
                onPress={() =>
                  control(() =>
                    spotifyApi("repeat", {
                      deviceId,
                      mode:
                        playback?.repeat === "track"
                          ? "off"
                          : playback?.repeat === "context"
                            ? "track"
                            : "context",
                    }),
                  )
                }
              />
              <IconButton
                icon="queue-music"
                accessibilityLabel="Spotify playback queue"
                onPress={() => setShowQueue(!showQueue)}
              />
            </>
          </View>
        </>
      )}
      {embedded && focused && (
        <View className="gap-2">
          <PublicEmbed key={embedded} url={embedded} height={352} />
          <Button onPress={closeEmbedded}>
            <Text>Close embedded player</Text>
          </Button>
        </View>
      )}
      {scrollToDevices && (
        <View className="gap-2">
          <View className="flex-row items-center justify-between">
            <Text bold>Playback device</Text>
            <IconButton
              icon="cached"
              accessibilityLabel="Refresh Spotify devices"
              onPress={refresh}
            />
          </View>
          {deviceError ? (
            <Text accessibilityLiveRegion="polite">{deviceError}</Text>
          ) : null}
          {!devices.length && (
            <Text muted size="sm">
              No available Connect devices. Connect controls require Premium.
            </Text>
          )}
          <Text size="sm" muted>
            To play on this phone, start Spotify here, refresh devices and
            select your phone. You can also use the embedded player.
          </Text>
          <Button onPress={openEmbedded}>
            <Text>Use embedded player</Text>
          </Button>
          {devices.map((device) => (
            <Button
              key={device.id}
              disabled={device.restricted || busy}
              onPress={() => select(device.id)}
              className="min-h-10 justify-start gap-2 py-2"
            >
              <Icon
                name={
                  current?.id === device.id
                    ? "check-circle"
                    : "volume-up-filled"
                }
                size={17}
              />
              <Text size="sm" className="flex-1">
                {device.name}
                {device.restricted ? " · Unavailable" : ""}
              </Text>
            </Button>
          ))}
        </View>
      )}
      {showQueue && expanded && (
        <View className="gap-2">
          <Text bold>Up next</Text>
          {queue.error ? (
            <Text>{errorText(queue.error)}</Text>
          ) : queue.data?.length ? (
            queue.data.map((t, i) => (
              <Pressable key={t.id + i} onPress={() => onTrack(t)}>
                <Text size="sm">
                  {t.title} · {t.artist}
                </Text>
              </Pressable>
            ))
          ) : (
            <Text muted>
              {queue.isLoading ? "Loading queue…" : "Queue is empty."}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
