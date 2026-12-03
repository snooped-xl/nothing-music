// Copyright (C) 2024 - present, MissingCore
// SPDX-License-Identifier: AGPL-3.0-only

import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useMemo } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { usePlaybackStore } from "~/stores/Playback/store";
import { PlaybackControls } from "~/stores/Playback/actions";
import { usePreferenceStore } from "~/stores/Preference/store";

import { animatedPositionAtom, isSeekingAtom } from "./Seekbar.context";

type Position = { x: number; y: number };

export function useVinylSeekbar(size: number) {
  const revolutionDuration = usePreferenceStore((s) =>
    s.standardVinylSpeed ? 1.8 : 24,
  );
  const duration = usePlaybackStore((s) => s.activeTrack?.duration ?? 0);

  const timedPosition = useAtomValue(animatedPositionAtom);
  const setIsSeeking = useSetAtom(isSeekingAtom);

  //#region Layout Calculation + Vinyl Styling
  // The gesture host stays unrotated. Its local coordinates remain accurate as lyrics move or scale it.
  const radius = size / 2;

  const vinylStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${convertUnit(timedPosition.get(), revolutionDuration)}deg` },
    ],
  }));

  const isWithinBound = useCallback(
    ({ x, y }: Position) => {
      "worklet";
      return Math.hypot(x - radius, y - radius) <= radius;
    },
    [radius],
  );
  const getAngle = useCallback(
    ({ x, y }: Position) => {
      "worklet";
      return Math.atan2(y - radius, x - radius);
    },
    [radius],
  );

  //#region Gesture
  const gestureInBound = useSharedValue(true);
  const prevAngle = useSharedValue(0);
  const hasUpdatedPosition = useSharedValue(false);

  const seekGesture = usePanGesture({
    shouldCancelWhenOutside: true,
    enabled: gestureInBound,
    onActivate: ({ x, y }) => {
      if (!isWithinBound({ x, y })) {
        return gestureInBound.set(false);
      }

      scheduleOnRN(setIsSeeking, true);
      prevAngle.set(getAngle({ x, y }));
    },
    onUpdate: ({ x, y }) => {
      if (!isWithinBound({ x, y })) {
        return gestureInBound.set(false);
      }

      let currAngle = getAngle({ x, y });
      // Ensure arctan calculation is continuous.
      while (currAngle < prevAngle.get() - Math.PI) currAngle += 2 * Math.PI;
      while (currAngle > prevAngle.get() + Math.PI) currAngle -= 2 * Math.PI;
      const rotateAmount = ((currAngle - prevAngle.get()) * 180) / Math.PI;

      prevAngle.set(currAngle);

      // Calculate new position.
      const changeDelta = convertUnit(
        rotateAmount,
        revolutionDuration,
        "degrees",
      );
      const newPosition = timedPosition.get() + changeDelta;
      if (newPosition < 0) timedPosition.set(0);
      else if (newPosition > duration) timedPosition.set(duration);
      else timedPosition.set(newPosition);

      hasUpdatedPosition.set(true);
    },
    onDeactivate: () => {
      if (hasUpdatedPosition.get())
        scheduleOnRN(PlaybackControls.seekTo, timedPosition.get());
    },
    onFinalize: () => {
      scheduleOnRN(setIsSeeking, false);
      gestureInBound.set(true);
      hasUpdatedPosition.set(false);
    },
  });
  //#endregion

  return useMemo(
    () => ({ seekGesture, vinylStyle }),
    [seekGesture, vinylStyle],
  );
}

//#region Utils
/**
 * Convert between seconds and the degrees representing the rotated state
 * of the vinyl. 1 full revolution (360deg) is 24s.
 *
 * **DEFAULTS** to converting seconds to degrees.
 */
function convertUnit(
  value: number,
  revolutionDuration: number,
  from?: "seconds" | "degrees",
) {
  "worklet";
  if (from === "degrees") return value * (revolutionDuration / 360);
  return value * (360 / revolutionDuration);
}
//#endregion
