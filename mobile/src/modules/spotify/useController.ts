// SPDX-License-Identifier: AGPL-3.0-only
import { useIsFocused } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { PlaybackControls } from "~/stores/Playback/actions";
import { playbackStore } from "~/stores/Playback/store";
import type { SpotifyAlbum, SpotifyPlaylist, SpotifyTrack } from "./api";
import { FEATURED_SPOTIFY_PLAYLIST, spotifyEmbedUrl } from "./public-player";
import { errorText, spotifyApi } from "./session";
import type { Transport } from "./SpotifyPlayer";

type Item = SpotifyTrack | SpotifyPlaylist | SpotifyAlbum;

type TrackContext = { playlistId?: string; albumId?: string };
export function useSpotifyController() {
  const client = useQueryClient();
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(
    AppState.currentState !== "background",
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) =>
      setForeground(s === "active"),
    );
    return () => sub.remove();
  }, []);
  const live = focused && foreground;
  const [selected, setSelected] = useState<string>();
  const [choosing, showDevices] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const pending = useRef<{ item: Item; context?: TrackContext } | null>(null);
  const [embedded, setEmbedded] = useState<string | null>(null);
  const devs = useQuery({
    queryKey: ["devices"],
    queryFn: () => spotifyApi("devices", undefined),
    enabled: live,
    staleTime: 8000,
  });
  const web = useQuery({
    queryKey: ["playback"],
    queryFn: () => spotifyApi("playback", undefined),
    enabled: live,
    refetchInterval: live ? 6000 : false,
    staleTime: 1500,
  });
  const devices = devs.data ?? [];
  const webActive =
    devs.data?.find((d) => d.active && !d.restricted)?.id ??
    (web.data?.device && !web.data.device.restricted
      ? web.data.device.id
      : undefined);
  const deviceId = devices.some(
    (device) => device.id === selected && !device.restricted,
  )
    ? selected
    : webActive;
  function refresh() {
    void client.invalidateQueries({ queryKey: ["devices"] });
    void client.invalidateQueries({ queryKey: ["playback"] });
  }
  async function control(fn: () => Promise<unknown>, starts = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const before = playbackStore.getState();
    try {
      await fn();
      if (
        starts &&
        before.isPlaying &&
        playbackStore.getState().activeKey === before.activeKey &&
        playbackStore.getState().isPlaying
      )
        await PlaybackControls.pause();
      refresh();
    } catch (e) {
      setError(errorText(e));
    }
    lock.current = false;
    setBusy(false);
  }
  async function start(item: Item, id: string, context?: TrackContext) {
    setEmbedded(null);
    await spotifyApi("play", {
      deviceId: id,
      ...("playable" in item
        ? {
            trackId: item.id,
            contextIndex: context ? item.contextIndex : undefined,
            playlistId: context?.playlistId,
            albumId: context?.albumId,
          }
        : "owner" in item
          ? { playlistId: item.id }
          : { albumId: item.id }),
    });
  }
  function play(item: Item, context?: TrackContext) {
    if ("playable" in item && !item.playable) {
      setError("This song is unavailable for this account.");
      return;
    }
    if (!deviceId) {
      pending.current = { item, context };
      showDevices(true);
      refresh();
      return;
    }
    void control(() => start(item, deviceId, context), true);
  }
  function select(id: string) {
    void control(async () => {
      const next = pending.current;
      await spotifyApi("transfer", {
        deviceId: id,
        play: !next && !!web.data?.playing,
      });
      setSelected(id);
      showDevices(false);
      if (next) {
        await start(next.item, id, next.context);
        pending.current = null;
      }
    }, !!pending.current);
  }
  function transport(action: Transport, positionMs?: number) {
    if (!deviceId) {
      showDevices(true);
      refresh();
      return;
    }
    void control(async () => {
      if (action === "resume") {
        await spotifyApi("play", { deviceId });
        return;
      }
      if (action === "seek") {
        await spotifyApi("seek", { deviceId, positionMs: positionMs ?? 0 });
        return;
      }
      await spotifyApi(action, { deviceId });
    }, action === "resume");
  }
  return {
    devices,
    deviceId,
    playback: web.data,
    busy,
    focused: live,
    control,
    refresh,
    play,
    select,
    embedded,
    closeEmbedded: () => setEmbedded(null),
    openEmbedded: () => {
      const item = pending.current?.item;
      const url = item
        ? "uri" in item
          ? item.uri
          : "spotify:album:" + item.id
        : FEATURED_SPOTIFY_PLAYLIST.url;
      setEmbedded(spotifyEmbedUrl(url));
      pending.current = null;
      showDevices(false);
    },
    transport,
    scrollToDevices: choosing,
    showDevices: (visible: boolean) => {
      if (!visible) pending.current = null;
      showDevices(visible);
    },
    error: error || (web.error ? errorText(web.error) : ""),
    deviceError: devs.error ? errorText(devs.error) : undefined,
  };
}
