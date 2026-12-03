// SPDX-License-Identifier: AGPL-3.0-only
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { AccessibilityInfo } from "react-native";
import {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { ScopedTheme, Uniwind } from "uniwind";

import { usePlaybackStore } from "~/stores/Playback/store";
import { useVinylCoverSample } from "~/modules/vinyl/cover-palette";
import { mix } from "~/modules/vinyl-visuals/geometry";
import { DEFAULT_VINYL_PALETTE } from "~/modules/vinyl-visuals/palette";
import type { VinylPalette } from "~/modules/vinyl-visuals/palette";
import {
  playbackTheme,
  playbackGradient,
  PLAYBACK_FADE_IN_MS,
  PLAYBACK_FADE_OUT_MS,
} from "~/modules/vinyl-visuals/playback-colours";
import type { PlaybackTheme } from "~/modules/vinyl-visuals/playback-colours";
import type { HexColor, ResolvedTheme } from "./core/constants";

function materialTheme(t: PlaybackTheme): ResolvedTheme {
  return {
    scheme: "dark",
    primary: t.primary,
    primaryDim: t.accent,
    onPrimary: t.onPrimary,
    onPrimaryVariant: t.onPrimary,
    secondary: t.secondary,
    secondaryDim: t.tertiary,
    onSecondary: t.onSecondary,
    onSecondaryVariant: t.onSecondary,
    error: "#ffada5",
    errorDim: "#ed9993",
    onError: "#250605",
    onErrorVariant: "#400a08",
    surface: t.background,
    surfaceDim: t.chrome,
    surfaceBright: t.layer,
    surfaceContainerLowest: t.layer,
    surfaceContainerLow: t.panel,
    surfaceContainer: t.panel,
    surfaceContainerHigh: t.raised,
    surfaceContainerHighest: mix(t.raised, t.ink, 0.08) as HexColor,
    onSurface: t.ink,
    onSurfaceVariant: t.muted,
    outline: t.outline,
    outlineVariant: t.outlineVariant,
    inverseSurface: t.ink,
    inverseOnSurface: t.onPrimary,
    placeholder: t.muted,
  };
}
const idle = { ...playbackTheme(), ...playbackGradient() };
const GradientContext = createContext<readonly [string, string, string]>([
  idle.lead,
  idle.middle,
  idle.trail,
]);
export const usePlaybackGradient = () => use(GradientContext);
const MaterialContext = createContext<ResolvedTheme>(materialTheme(idle));
const LightContext = createContext<{
  playing: boolean;
  palette: VinylPalette;
  artwork: string | null;
}>({ playing: false, palette: DEFAULT_VINYL_PALETTE, artwork: null });
const ReducedContext = createContext(false);
const PigmentsContext = createContext(DEFAULT_VINYL_PALETTE);
export const usePlaybackPigments = () => use(PigmentsContext);
export const usePlaybackReducedMotion = () => use(ReducedContext);
export const usePlaybackLight = () => use(LightContext);
export const usePlaybackTheme = () => use(MaterialContext);

/** Used by the visualiser and background artwork. Controls remain legible as colours fade. */
export function usePlaybackFade(visible = true) {
  const { playing } = usePlaybackLight();
  const reduced = use(ReducedContext);
  const show = visible && playing;
  const opacity = useSharedValue(show ? 1 : 0);
  useLayoutEffect(() => {
    const target = show ? 1 : 0;
    opacity.set(
      reduced
        ? target
        : withTiming(target, {
            duration: show ? PLAYBACK_FADE_IN_MS : PLAYBACK_FADE_OUT_MS,
            easing: Easing.inOut(Easing.quad),
          }),
    );
  }, [opacity, show, reduced]);
  return useAnimatedStyle(() => ({ opacity: opacity.get() }));
}

/** Drive Uniwind styles and native component props from the same interpolated colours. */
export function PlaybackThemeProvider({ children }: PropsWithChildren) {
  const artwork = usePlaybackStore((s) => s.activeTrack?.artwork ?? null);
  const playing = usePlaybackStore((s) => !!s.activeTrack && s.isPlaying);
  const { palette: sampled, pending } = useVinylCoverSample(artwork);
  const [retained, setRetained] = useState(DEFAULT_VINYL_PALETTE);
  const palette = pending ? retained : (sampled ?? DEFAULT_VINYL_PALETTE);
  useEffect(() => {
    if (!pending) setRetained(palette);
  }, [palette, pending]);
  const light = useMemo(
    () => ({ playing, palette, artwork }),
    [playing, palette, artwork],
  );
  const target = useMemo(
    () =>
      playing
        ? { ...playbackTheme(palette), ...playbackGradient(palette) }
        : idle,
    [playing, palette],
  );
  const initialReduced = useReducedMotion();
  const [reduced, setReduced] = useState(initialReduced);
  useEffect(() => {
    let current = true;
    const event = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (value) => {
        current = false;
        setReduced(value);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (current) setReduced(value);
      })
      .catch(() => {});
    return () => {
      current = false;
      event.remove();
    };
  }, []);
  const frame = useColourTransition(
    idle,
    target,
    reduced ? 0 : playing ? PLAYBACK_FADE_IN_MS : PLAYBACK_FADE_OUT_MS,
  );
  const colours = useMemo(() => materialTheme(frame), [frame]);
  const gradient = useMemo(
    () => [frame.lead, frame.middle, frame.trail] as const,
    [frame.lead, frame.middle, frame.trail],
  );
  const pigments = useColourTransition(
    DEFAULT_VINYL_PALETTE,
    palette,
    reduced ? 0 : PLAYBACK_FADE_IN_MS,
  );
  useLayoutEffect(() => {
    const variables = Object.fromEntries(
      Object.entries(colours)
        .filter(([key]) => key !== "scheme")
        .map(([key, value]) => ["--color-" + key, value]),
    );
    Uniwind.updateCSSVariables("playback", variables);
  }, [colours]);
  return (
    <ScopedTheme theme="playback">
      <LightContext value={light}>
        <PigmentsContext value={pigments}>
          <MaterialContext value={colours}>
            <GradientContext value={gradient}>
              <ReducedContext value={reduced}>{children}</ReducedContext>
            </GradientContext>
          </MaterialContext>
        </PigmentsContext>
      </LightContext>
    </ScopedTheme>
  );
}

/** Restart from the last displayed frame when another track arrives before the fade finishes. */
function useColourTransition<T extends { [Key in keyof T]: string }>(
  initial: T,
  target: T,
  duration: number,
) {
  const painted = useRef(initial);
  const [frame, setFrame] = useState(initial);
  useLayoutEffect(() => {
    const from = painted.current;
    if (from === target) return;
    const apply = (value: T) => {
      painted.current = value;
      setFrame(value);
    };
    if (duration === 0) {
      apply(target);
      return;
    }
    const start = performance.now();
    let handle = 0;
    let last = -Infinity;
    function step(now: number) {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      if (progress === 1) {
        apply(target);
        return;
      }
      // Only invalidate library rows during a transition, at most 30 times per second.
      if (now - last >= 1000 / 30 - 1) {
        last = now;
        const amount = progress * progress * (3 - 2 * progress);
        const next = { ...target };
        for (const key of Object.keys(target) as Array<keyof T>)
          next[key] = mix(from[key], target[key], amount) as T[typeof key];
        apply(next);
      }
      handle = requestAnimationFrame(step);
    }
    handle = requestAnimationFrame(step);
    return () => cancelAnimationFrame(handle);
  }, [target, duration]);
  return frame;
}
