// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SpotifyDevice,
  SpotifyPlayback,
  SpotifyOperations,
} from "../../mobile/src/modules/spotify/api";
import type { Player } from "./player";

const SDK_ORIGIN = "music-app://spotify-player";
type Session = Awaited<ReturnType<Window["music"]["spotifySession"]>>;
type Command =
  | "play"
  | "pause"
  | "previous"
  | "next"
  | "enqueue"
  | "seek"
  | "shuffle"
  | "repeat"
  | "volume"
  | "transfer";
export const spotifyError = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );
const call = <K extends keyof SpotifyOperations>(
  method: K,
  args: SpotifyOperations[K][0],
) => window.music.spotifyRequest(method, args);
export { call as spotifyCall };

export function useSpotifyTransport(visible: boolean, local: Player) {
  const [session, setSession] = useState<Session>();
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState("");
  const [playback, setPlayback] = useState<SpotifyPlayback | null>(null);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [preferred, setPreferred] = useState("");
  const [engaged, setEngaged] = useState(false);
  const [outputs, setOutputs] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [sdkId, setSdkId] = useState("");
  const [sdkAttempt, setSdkAttempt] = useState(0);
  const [receivedAt, setReceivedAt] = useState(0);
  const [docVisible, setDocVisible] = useState(!document.hidden);
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const commandPending = useRef(false);
  const seq = useRef(0);
  const authGeneration = useRef(0);
  const ownedDevice = useRef("");
  const requestedDevice = useRef("");
  const pollBlockedUntil = useRef(0);
  const inForeground = useRef(false);
  inForeground.current = (visible || engaged) && docVisible;
  useEffect(() => {
    const change = () => setDocVisible(!document.hidden);
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  useEffect(() => {
    if (!visible || session) return;
    let current = true;
    void window.music
      .spotifySession()
      .then((value) => {
        if (current) setSession(value);
      })
      .catch((e) => {
        if (current) setError(spotifyError(e));
      });
    return () => {
      current = false;
    };
  }, [visible, session]);

  const refresh = useCallback(
    async (includeDevices = false) => {
      if (!session?.authenticated) return;
      const id = ++seq.current;
      setRefreshing(includeDevices);
      const jobs = [
        call("playback", undefined).then((value) => {
          if (id === seq.current) {
            setPlayback(value);
            setReceivedAt(Date.now());
            if (
              ownedDevice.current &&
              value?.device?.id &&
              value.device.id !== ownedDevice.current
            ) {
              ownedDevice.current = "";
              setEngaged(false);
            }
          }
        }),
      ];
      if (includeDevices)
        jobs.push(
          call("devices", undefined).then((value) => {
            if (id === seq.current) {
              setDevices(value);
              setPreferred((prior) =>
                value.some((d) => d.id === prior && !d.restricted) ? prior : "",
              );
            }
          }),
        );
      const result = await Promise.allSettled(jobs);
      if (id !== seq.current) return;
      setRefreshing(false);
      const failure = result.find((entry) => entry.status === "rejected");
      if (failure?.status === "rejected") {
        const message = spotifyError(failure.reason);
        setError(message);
        // Back off polling when Spotify enforces a rate limit.
        if (/429|rate.limit|too many|retry after/i.test(message))
          pollBlockedUntil.current = Date.now() + 60_000;
        void window.music
          .spotifySession()
          .then((value) => {
            if (!value.authenticated) setSession(value);
          })
          .catch(() => {});
      }
    },
    [session?.authenticated],
  );

  useEffect(() => {
    if (!session?.authenticated || (!visible && !engaged) || !docVisible)
      return;
    let active = true;
    let laps = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      if (Date.now() >= pollBlockedUntil.current && !commandPending.current)
        await refresh(visible && laps++ % 4 === 0);
      if (active) timer = setTimeout(() => void update(), 6000);
    }
    void update();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session?.authenticated, visible, engaged, docVisible, refresh]);

  // A registered SDK output stays connected when the user leaves the Spotify section.
  useEffect(() => {
    if (!session?.authenticated) return;
    let current = true;
    let element: HTMLIFrameElement | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    function message(event: MessageEvent) {
      if (
        event.source !== element?.contentWindow ||
        event.origin !== SDK_ORIGIN ||
        event.data?.source !== "nothing-spotify-output"
      )
        return;
      const { status, detail } = event.data;
      if (
        status === "ready" &&
        typeof detail === "string" &&
        detail.length < 256
      ) {
        clearTimeout(watchdog);
        setSdkId(detail);
        setDeviceNotice("");
        if (inForeground.current) void refresh(true);
      }
      if (status === "unavailable") {
        clearTimeout(watchdog);
        setSdkId("");
        setDeviceNotice(String(detail).slice(0, 250));
      }
      if (
        status === "changed" &&
        inForeground.current &&
        !commandPending.current &&
        Date.now() >= pollBlockedUntil.current
      )
        void refresh();
    }
    async function prepare() {
      try {
        await navigator.requestMediaKeySystemAccess("com.widevine.alpha", [
          {
            initDataTypes: ["cenc"],
            audioCapabilities: [
              { contentType: 'audio/mp4; codecs="mp4a.40.2"' },
            ],
          },
        ]);
        if (!current) return;
        element = document.createElement("iframe");
        element.hidden = true;
        element.title = "Spotify protected audio output";
        element.allow = "encrypted-media; autoplay";
        element.sandbox.add("allow-scripts", "allow-same-origin");
        element.src = SDK_ORIGIN + "/index.html";
        frame.current = element;
        document.body.append(element);
        watchdog = setTimeout(() => {
          if (current)
            setDeviceNotice(
              "Spotify could not register this computer. Choose a Connect device.",
            );
        }, 25000);
      } catch {
        if (current)
          setDeviceNotice(
            "This installation has no local Spotify audio output. Choose a Spotify Connect device.",
          );
      }
    }
    window.addEventListener("message", message);
    void prepare();
    return () => {
      current = false;
      clearTimeout(watchdog);
      window.removeEventListener("message", message);
      element?.remove();
      frame.current = null;
    };
  }, [session?.authenticated, sdkAttempt, refresh]);

  useEffect(() => {
    if (!local.playing || !ownedDevice.current) return;
    const deviceId = ownedDevice.current;
    ownedDevice.current = "";
    setEngaged(false);
    if (deviceId === sdkId)
      frame.current?.contentWindow?.postMessage("pause", SDK_ORIGIN);
    void call("pause", { deviceId }).catch(() => {});
  }, [local.playing, sdkId]);
  const activated = devices.find((d) => d.active && !d.restricted)?.id;
  const available = devices.filter((d) => !d.restricted);
  if (sdkId && !available.some((d) => d.id === sdkId)) {
    available.push({
      id: sdkId,
      name: "Nothing Music on this computer",
      type: "Computer",
      active: false,
      restricted: false,
      volume: null,
    });
  }
  const active = playback?.device;
  const deviceId =
    preferred ||
    (active && !active.restricted ? active.id : "") ||
    activated ||
    sdkId ||
    (available.length === 1 ? available[0].id : "");
  requestedDevice.current = deviceId;

  async function command<K extends Command>(
    method: K,
    args: Omit<SpotifyOperations[K][0], "deviceId">,
    destination = requestedDevice.current,
  ) {
    if (commandPending.current) return false;
    if (!destination) {
      setError(
        "Choose an available Spotify output first. Open Spotify on the device if it is missing.",
      );
      return false;
    }
    const version = authGeneration.current;
    commandPending.current = true;
    setBusy(true);
    setError("");
    frame.current?.contentWindow?.postMessage("activate", SDK_ORIGIN);
    try {
      await call(method, {
        ...args,
        deviceId: destination,
      } as SpotifyOperations[K][0]);
      if (version !== authGeneration.current) return false;
      if (
        method === "play" ||
        (method === "transfer" && (args as { play: boolean }).play)
      ) {
        local.pause();
        ownedDevice.current = destination;
        setEngaged(true);
      }
      if (method === "transfer" || method === "play") setPreferred(destination);
      if (method === "pause")
        setPlayback((old) => old && { ...old, playing: false });
      if (method === "seek") {
        setPlayback(
          (old) =>
            old && {
              ...old,
              positionMs: (args as { positionMs: number }).positionMs,
            },
        );
        setReceivedAt(Date.now());
      }
      // Connect acknowledges commands before it publishes the new player state.
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (version === authGeneration.current)
        await refresh(method === "transfer");
      return true;
    } catch (e) {
      if (version === authGeneration.current) setError(spotifyError(e));
      return false;
    } finally {
      commandPending.current = false;
      setBusy(false);
    }
  }
  async function login(clientId: string) {
    const id = ++authGeneration.current;
    setAuthBusy(true);
    setError("");
    try {
      const result = await window.music.spotifyLogin(clientId.trim());
      if (id === authGeneration.current) setSession(result);
    } catch (e) {
      if (id === authGeneration.current) setError(spotifyError(e));
    } finally {
      if (id === authGeneration.current) setAuthBusy(false);
    }
  }
  async function cancel() {
    ++authGeneration.current;
    try {
      await window.music.spotifyCancel();
      setSession(await window.music.spotifySession());
      setError("");
    } catch (e) {
      setError(spotifyError(e));
    } finally {
      setAuthBusy(false);
    }
  }
  async function disconnect() {
    try {
      ++authGeneration.current;
      ++seq.current;
      await window.music.spotifyDisconnect();
      setSession(await window.music.spotifySession());
      setSdkId("");
      setPreferred("");
      setDevices([]);
      setPlayback(null);
      setEngaged(false);
      setOutputs(false);
      setError("");
      setDeviceNotice("");
      ownedDevice.current = "";
    } catch (e) {
      setError(spotifyError(e));
    }
  }
  return {
    session,
    outputs,
    setOutputs,
    authBusy,
    login,
    cancel,
    disconnect,
    playback,
    receivedAt,
    devices: available,
    deviceId,
    engaged,
    refresh,
    refreshing,
    command,
    busy,
    error,
    setError,
    deviceNotice,
    retrySdk: () => {
      setDeviceNotice("");
      setSdkAttempt((n) => n + 1);
    },
    sdkId,
  };
}
export type SpotifyTransport = ReturnType<typeof useSpotifyTransport>;
