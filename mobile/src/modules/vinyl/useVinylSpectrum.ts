// SPDX-License-Identifier: AGPL-3.0-only
import { useSyncExternalStore } from "react";
import { AppState, TurboModuleRegistry, type TurboModule } from "react-native";

import {
  createVinylPeakMeter,
  SILENT_VINYL_FRAME,
  vinylFrameFromBands,
  type VinylFrame,
} from "~/modules/vinyl-visuals";

interface NativeSignal extends TurboModule {
  setActive(active: boolean): boolean;
  frame(): number[];
}

const silence = { frame: SILENT_VINYL_FRAME, time: 0 };
let latest = silence;
let withPeaks = silence;
const listeners = new Set<() => void>();
const peakListeners = new Set<() => void>();
const peakMeter = createVinylPeakMeter();
let stop: (() => void) | undefined;
let previousSampleAt = 0;

function publish(frame: VinylFrame, now: number) {
  const silent = frame === SILENT_VINYL_FRAME;
  if (silent && latest.frame === frame) return;
  const seconds =
    frame.level > 0.005 && previousSampleAt > 0
      ? Math.min(0.1, (now - previousSampleAt) / 1000)
      : 0;
  previousSampleAt = silent ? 0 : now;
  latest = { frame, time: latest.time + seconds };
  if (silent) peakMeter.reset();
  withPeaks =
    peakListeners.size && !silent
      ? { frame: peakMeter.update(frame, now / 1000), time: latest.time }
      : latest;
  for (const listener of listeners) listener();
  for (const listener of peakListeners) listener();
}

function observe() {
  const signal = TurboModuleRegistry.get<NativeSignal>("NothingVinylSignal");
  if (!signal) return;
  let timer: ReturnType<typeof setInterval> | undefined;
  const setForeground = (foreground: boolean) => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    signal.setActive(foreground);
    if (foreground) {
      let releaseUntil = 0;
      timer = setInterval(() => {
        const values = signal.frame();
        const [level = 0, beat = 0] = values;
        const now = performance.now();
        if (level > 0) releaseUntil = now + 1850;
        publish(
          values.length === 34 &&
            (level > 0 || (peakListeners.size > 0 && now < releaseUntil))
            ? vinylFrameFromBands(values.slice(2), level, beat)
            : SILENT_VINYL_FRAME,
          now,
        );
      }, 40);
    } else {
      publish(SILENT_VINYL_FRAME, performance.now());
    }
  };
  const subscription = AppState.addEventListener("change", (state) =>
    setForeground(state === "active"),
  );
  setForeground(AppState.currentState === "active");
  return () => {
    subscription.remove();
    setForeground(false);
  };
}

function subscribe(listener: () => void, peaks: boolean) {
  const group = peaks ? peakListeners : listeners;
  group.add(listener);
  if (listeners.size + peakListeners.size === 1) stop = observe();
  return () => {
    group.delete(listener);
    if (!peakListeners.size) peakMeter.reset();
    if (!listeners.size && !peakListeners.size) {
      stop?.();
      stop = undefined;
    }
  };
}

const subscribeNormal = (listener: () => void) => subscribe(listener, false);
const subscribePeaks = (listener: () => void) => subscribe(listener, true);
const subscribeNothing = () => () => {};
const snapshot = () => latest;
const peakSnapshot = () => withPeaks;
let idle = silence;
function silentSnapshot() {
  // A pause fades in place. Preserve the clock when switching to a silent or reduced-motion scene.
  if (idle.time !== latest.time)
    idle = { frame: SILENT_VINYL_FRAME, time: latest.time };
  return idle;
}

/** Publish the audio, its clock, and optional peak hold atomically in a single render. */
export function useVinylSpectrum(enabled: boolean, peaks: boolean) {
  return useSyncExternalStore(
    enabled ? (peaks ? subscribePeaks : subscribeNormal) : subscribeNothing,
    enabled ? (peaks ? peakSnapshot : snapshot) : silentSnapshot,
    silentSnapshot,
  );
}
