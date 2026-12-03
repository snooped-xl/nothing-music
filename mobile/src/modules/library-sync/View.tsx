// SPDX-License-Identifier: AGPL-3.0-only

import { nativeMusicSync } from "@missingcore/native-utils";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, TextInput, View } from "react-native";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import { clearAllQueries } from "~/lib/react-query";
import { ScrollLayout } from "~/navigation/layouts/ScrollLayout";
import {
  desktopRequested,
  forgetPeer,
  loadPeer,
  pairWithDesktop,
  syncErrorMessage,
  synchronize,
} from "./engine";
import { removalOf, valueOf } from "./model";
import type { Peer } from "./model";
import { markRemoval, setPriorityMode, useSyncState } from "./state";

export default function LibrarySync() {
  const state = useSyncState();
  const [peer, setPeer] = useState<Peer>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const running = useRef(false);
  useEffect(() => {
    void loadPeer()
      .then(setPeer)
      .catch((error) => setStatus(syncErrorMessage(error)));
  }, []);

  const sync = useCallback(async (target: Peer) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      setStatus(await synchronize(target, setStatus));
    } catch (error) {
      setStatus(syncErrorMessage(error));
    } finally {
      const saved = await loadPeer().catch(() => undefined);
      if (saved && saved.address !== target.address) setPeer(saved);
      running.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!peer) return;
    let mounted = true;
    let checking = false;
    let handled = false;
    const timer = setInterval(() => {
      if (!mounted || checking || running.current) return;
      checking = true;
      void desktopRequested(peer)
        .then((requested) => {
          if (mounted && requested && !handled && !running.current)
            void sync(peer);
          handled = requested;
        })
        .catch(() => {})
        .finally(() => {
          checking = false;
        });
    }, 2500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [peer, sync]);

  async function pair(value: string) {
    if (!value) return;
    setBusy(true);
    try {
      setPeer(await pairWithDesktop(value));
      setCode("");
      setStatus("Paired. Ready to sync.");
    } catch (error) {
      setStatus(syncErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const pending = Object.entries(state.library.tracks).filter(
    ([, track]) => removalOf(track) === "trash",
  );
  const unsynced = Object.keys(state.trash).filter((id) => !state.copies[id]);
  const conflicts = Object.entries(state.library.tracks).filter(
    ([, track]) =>
      new Set(track.priority?.map((revision) => revision.value)).size > 1,
  );

  return (
    <ScrollLayout title="Library Sync">
      <View className="gap-4 px-4 pb-8">
        <View className="gap-3 rounded-xl bg-surfaceContainerLowest p-4">
          <Text bold size="lg">
            Desktop pairing
          </Text>
          {peer ? (
            <>
              <Text muted>{peer.address}</Text>
              <Button disabled={busy} onPress={() => void sync(peer)}>
                <Text>Sync library</Text>
              </Button>
              <Text muted>
                If covers are saved beside your music, allow access to the music
                folder to include its images.
              </Text>
              <Button
                filled={false}
                disabled={busy}
                onPress={() => {
                  void nativeMusicSync
                    .allowCoverFolder()
                    .then((added) => {
                      if (added)
                        setStatus(
                          "Cover folder added. Sync the library to send its artwork.",
                        );
                    })
                    .catch((error) => setStatus(syncErrorMessage(error)));
                }}
              >
                <Text>Allow a cover folder</Text>
              </Button>
              <Button
                filled={false}
                disabled={busy}
                onPress={() => {
                  void forgetPeer()
                    .then(() => {
                      setPeer(undefined);
                      setStatus("Desktop forgotten.");
                    })
                    .catch((error) => setStatus(syncErrorMessage(error)));
                }}
              >
                <Text>Forget desktop</Text>
              </Button>
            </>
          ) : (
            <>
              <Text muted>
                Keep the desktop app open on the same network, then generate a
                pairing code on its Sync page.
              </Text>
              <Button
                disabled={busy}
                onPress={() => {
                  void nativeMusicSync
                    .scanCode()
                    .then(pair)
                    .catch((error) => setStatus(syncErrorMessage(error)));
                }}
              >
                <Text>Scan pairing QR code</Text>
              </Button>
              <TextInput
                accessibilityLabel="Pairing code"
                placeholder="Or paste pairing code"
                placeholderTextColorClassName="accent-onSurfaceVariant"
                autoCapitalize="none"
                autoCorrect={false}
                value={code}
                onChangeText={setCode}
                className="rounded-lg bg-surfaceContainer px-3 py-2 text-onSurface"
              />
              <Button
                filled={false}
                disabled={busy || !code.trim()}
                onPress={() => void pair(code)}
              >
                <Text>Pair with code</Text>
              </Button>
            </>
          )}
          {!!status && <Text accessibilityLiveRegion="polite">{status}</Text>}
        </View>
        <View className="gap-3 rounded-xl bg-surfaceContainerLowest p-4">
          <Text bold size="lg">
            Priority Shuffle
          </Text>
          <Text muted>
            Use Low, Medium and High tags when building a shuffled queue. Edit a
            tag from a track’s menu.
          </Text>
          <Button
            filled={false}
            onPress={() => setPriorityMode(!state.priorityShuffle)}
          >
            <Text>{state.priorityShuffle ? "On" : "Off"}</Text>
          </Button>
        </View>
        <View className="gap-3 rounded-xl bg-surfaceContainerLowest p-4">
          <Text bold size="lg">
            Trash
          </Text>
          {!pending.length &&
            !unsynced.length &&
            !Object.keys(state.deletionErrors).length && (
              <Text muted>Trash is empty.</Text>
            )}
          {pending.map(([id, track]) => (
            <View key={id} className="gap-2">
              <Text>{valueOf(track.audio)?.title}</Text>
              <View className="flex-row flex-wrap gap-2">
                <Button
                  filled={false}
                  disabled={busy}
                  onPress={() => {
                    markRemoval(id, "active");
                    clearAllQueries();
                  }}
                >
                  <Text>Restore</Text>
                </Button>
                <Button
                  filled={false}
                  disabled={busy || !peer}
                  onPress={() =>
                    Alert.alert(
                      "Delete everywhere?",
                      "The next sync will permanently delete the copies of this audio version.",
                      [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Delete on sync",
                          style: "destructive",
                          onPress: () => {
                            try {
                              markRemoval(id, "delete");
                              setStatus(
                                "Deletion is queued for the next sync.",
                              );
                            } catch (error) {
                              setStatus(syncErrorMessage(error));
                            }
                          },
                        },
                      ],
                    )
                  }
                >
                  <Text>Delete everywhere</Text>
                </Button>
              </View>
            </View>
          ))}
          {unsynced.map((id) => (
            <View key={id} className="gap-2">
              <Text muted>Local track awaiting first sync</Text>
              <Button
                filled={false}
                disabled={busy}
                onPress={() => {
                  markRemoval(id, "active");
                  clearAllQueries();
                }}
              >
                <Text>Restore</Text>
              </Button>
            </View>
          ))}
          {Object.entries(state.deletionErrors).map(([id, error]) => (
            <Text key={id}>
              {valueOf(state.library.tracks[id]?.audio)?.title} — {error}
            </Text>
          ))}
        </View>
        {!!conflicts.length && (
          <View className="gap-3 rounded-xl bg-surfaceContainerLowest p-4">
            <Text bold size="lg">
              Priority conflicts
            </Text>
            {conflicts.map(([id, track]) => (
              <Text key={id}>
                {valueOf(track.audio)?.title} — choose a priority again from its
                track menu.
              </Text>
            ))}
          </View>
        )}
      </View>
    </ScrollLayout>
  );
}
