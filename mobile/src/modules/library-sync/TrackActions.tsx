// SPDX-License-Identifier: AGPL-3.0-only

import { Alert, View } from "react-native";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import { clearAllQueries } from "~/lib/react-query";
import { Queue } from "~/stores/Playback/actions";
import type { Priority } from "./model";
import {
  markRemoval,
  setTrackPriority,
  trackPriority,
  useSyncState,
} from "./state";

const priorities = [
  ["Auto", null],
  ["Low", "low"],
  ["Medium", "medium"],
  ["High", "high"],
] as const;

export function SyncTrackActions({ id, name }: { id: string; name: string }) {
  useSyncState();
  const active = trackPriority(id) ?? null;
  function set(priority: Priority | null) {
    setTrackPriority(id, priority);
  }
  return (
    <View className="gap-2 rounded-lg bg-surfaceContainerLowest p-3">
      <Text bold>Shuffle priority</Text>
      <View className="flex-row flex-wrap gap-1">
        {priorities.map(([label, value]) => (
          <Button
            key={label}
            filled={value === active}
            onPress={() => set(value)}
          >
            <Text>{label}</Text>
          </Button>
        ))}
      </View>
      <Button
        filled={false}
        onPress={() =>
          Alert.alert("Move to Trash?", name, [
            { text: "Cancel", style: "cancel" },
            {
              text: "Move to Trash",
              style: "destructive",
              onPress: () => {
                markRemoval(id, "trash");
                void Queue.removeIds([id]);
                clearAllQueries();
              },
            },
          ])
        }
      >
        <Text>Move to Trash</Text>
      </Button>
    </View>
  );
}
