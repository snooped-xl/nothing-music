// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { Modal, ScrollView, View } from "react-native";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import { TextInput } from "~/components/next/base/input";
import { IconButton } from "~/components/next/base/button-icon";
import type { SpotifyTrack } from "./api";
import { SpotifyLocalLyrics } from "./LocalLyrics";
import { errorText, spotifyApi } from "./session";

export function TrackOptions({
  track,
  deviceId,
  userId,
  close,
}: {
  track: SpotifyTrack;
  deviceId?: string;
  userId?: string;
  close: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const saved = useQuery({
    queryKey: ["contains", track.id],
    queryFn: () => spotifyApi("contains", { ids: [track.id] }),
  });
  const lists = useInfiniteQuery({
    queryKey: ["editable-playlists"],
    queryFn: ({ pageParam }) => spotifyApi("playlists", { offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (p) => p.nextOffset,
    enabled: choosing,
  });
  async function apply(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
      void client.invalidateQueries({ queryKey: ["library"] });
      void client.invalidateQueries({ queryKey: ["queue"] });
      close();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }
  return (
    <Modal transparent visible onRequestClose={close} animationType="fade">
      <View className="flex-1 justify-end bg-black/50">
        <ScrollView
          contentContainerClassName="gap-3 p-5 pb-safe-offset-4"
          className="max-h-4/5 grow-0 rounded-t-3xl bg-surfaceContainer"
        >
          <View className="flex-row items-center justify-between gap-2">
            <Text bold numberOfLines={2} className="flex-1">
              {track.title}
            </Text>
            <IconButton
              icon="close"
              accessibilityLabel="Close song options"
              onPress={close}
            />
          </View>
          <Button
            disabled={busy || !saved.data}
            onPress={() =>
              void apply(async () => {
                const next = !saved.data?.[0];
                await spotifyApi("save", { id: track.id, saved: next });
                client.setQueryData(["contains", track.id], [next]);
              })
            }
          >
            <Text>
              {saved.data?.[0]
                ? "Remove from Liked songs"
                : "Save to Liked songs"}
            </Text>
          </Button>
          <SpotifyLocalLyrics key={track.id} track={track} />
          {saved.error ? <Text>{errorText(saved.error)}</Text> : null}
          <>
            <Button
              disabled={busy || !deviceId}
              onPress={() =>
                void apply(() =>
                  spotifyApi("enqueue", { id: track.id, deviceId }),
                )
              }
            >
              <Text>Add to queue</Text>
            </Button>
          </>
          <Button disabled={busy} onPress={() => setChoosing(!choosing)}>
            <Text>Add to playlist</Text>
          </Button>
          {choosing && (
            <>
              <Text bold>Choose a playlist</Text>
              {lists.data?.pages
                .flatMap((p) => p.items)
                .filter(
                  (p) => p.collaborative || (!!userId && p.ownerId === userId),
                )
                .map((p) => (
                  <Button
                    disabled={busy}
                    key={p.id}
                    onPress={() =>
                      void apply(() =>
                        spotifyApi("addToPlaylist", {
                          playlistId: p.id,
                          trackId: track.id,
                        }),
                      )
                    }
                  >
                    <Text>{p.title}</Text>
                  </Button>
                ))}
              {lists.hasNextPage && (
                <Button
                  disabled={lists.isFetchingNextPage}
                  onPress={() => void lists.fetchNextPage()}
                >
                  <Text>More playlists</Text>
                </Button>
              )}
              {lists.error ? <Text>{errorText(lists.error)}</Text> : null}
              <TextInput.Pill
                placeholder="New private playlist name"
                accessibilityLabel="New private playlist name"
                value={name}
                onChangeText={setName}
                maxLength={100}
              />
              <Button
                disabled={busy || !name.trim()}
                onPress={() =>
                  void apply(async () => {
                    const p = await spotifyApi("createPlaylist", {
                      name: name.trim(),
                    });
                    client.setQueryData(["editable-playlists"], undefined);
                    void client.invalidateQueries({
                      queryKey: ["editable-playlists"],
                    });
                    setName("");
                    await spotifyApi("addToPlaylist", {
                      playlistId: p.id,
                      trackId: track.id,
                    });
                  })
                }
              >
                <Text>Create private playlist and add song</Text>
              </Button>
            </>
          )}
          {error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
