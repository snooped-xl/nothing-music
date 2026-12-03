// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { clock } from "./types";
import { Icon, IconButton } from "./ui";
import type { SpotifyTransport } from "./spotify-transport";
import { tr } from "./language";

export function SpotifyArt({
  url,
  icon = "music-note",
}: {
  url?: string | null;
  icon?: string;
}) {
  const [failed, setFailed] = useState("");
  return (
    <span className="sp-art">
      {url && failed !== url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
        />
      ) : (
        <Icon name={icon} size={22} />
      )}
    </span>
  );
}
function Slider({
  label,
  value,
  max,
  step,
  change,
  disabled,
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  change(value: number): void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  function commit(value: number) {
    if (draft !== null) {
      setDraft(null);
      change(value);
    }
  }
  return (
    <input
      type="range"
      aria-label={tr(label)}
      min={0}
      max={max}
      step={step}
      disabled={disabled}
      value={draft ?? Math.min(max, Math.max(0, value))}
      onChange={(e) => setDraft(+e.target.value)}
      onPointerUp={(e) => commit(+e.currentTarget.value)}
      onKeyUp={(e) => commit(+e.currentTarget.value)}
      onBlur={(e) => commit(+e.currentTarget.value)}
    />
  );
}
export function SpotifyControls({
  t,
  open,
  compact,
}: {
  t: SpotifyTransport;
  open(): void;
  compact: boolean;
}) {
  const { playback, busy } = t;
  const track = playback?.track;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!playback?.playing) return;
    const tick = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(tick);
  }, [playback?.playing]);
  const duration = track?.durationMs || 0;
  const position = Math.min(
    duration,
    (playback?.positionMs || 0) +
      (playback?.playing ? Math.max(0, now - t.receivedAt) : 0),
  );
  const disabled = busy || !t.deviceId;
  return (
    <footer
      className={"mini spotify-transport" + (compact ? " sp-compact" : "")}
      aria-label="Spotify playback controls"
    >
      <button
        className="mini-track"
        onClick={open}
        aria-label="Open Spotify player"
      >
        <SpotifyArt url={track?.cover} />
        <span>
          <strong>{track?.title || tr("Spotify")}</strong>
          <small>{track?.artist || tr("Choose music to play")}</small>
        </span>
      </button>
      <div className="mini-controls">
        <IconButton
          icon="skip-previous-filled"
          label="Previous Spotify track"
          disabled={disabled || !track}
          onClick={() => void t.command("previous", {})}
        />
        <IconButton
          icon={playback?.playing ? "pause-filled" : "play-arrow-filled"}
          cls="mini-play"
          label={playback?.playing ? "Pause Spotify" : "Resume Spotify"}
          disabled={disabled || !track}
          onClick={() =>
            void t.command(playback?.playing ? "pause" : "play", {})
          }
        />
        <IconButton
          icon="skip-next-filled"
          label="Next Spotify track"
          disabled={disabled || !track}
          onClick={() => void t.command("next", {})}
        />
      </div>
      <div className="mini-seek">
        <span>{clock(position / 1000)}</span>
        <Slider
          label="Spotify playback position"
          value={position}
          max={duration || 1}
          step={1000}
          disabled={disabled || !duration}
          change={(positionMs) => void t.command("seek", { positionMs })}
        />
        <span>{clock(duration / 1000)}</span>
      </div>
      <button
        className="sp-output-name"
        onClick={() => {
          open();
          t.setOutputs(true);
        }}
      >
        <Icon name="graphic-eq" size={16} />
        {playback?.device?.name ||
          t.devices.find((d) => d.id === t.deviceId)?.name ||
          tr("Choose output")}
      </button>
    </footer>
  );
}

export function SpotifyOutputs({ t }: { t: SpotifyTransport }) {
  const [receiver, setReceiver] = useState(false);
  const [starting, setStarting] = useState(false);
  const active = t.playback?.device;
  const chosen = t.devices.find((d) => d.id === t.deviceId);
  return (
    <section className="sp-output" aria-label="Spotify output">
      <div className="sp-output-head">
        <div>
          <h3>{tr("Playback output")}</h3>
          <p>
            {active
              ? tr("Active device") + " · " + active.name
              : tr("Choose where Spotify should play.")}
          </p>
        </div>
        <IconButton
          icon="update"
          label="Refresh Spotify devices"
          disabled={t.refreshing}
          onClick={() => void t.refresh(true)}
        />
      </div>
      <label className="sp-device">
        <Icon name="graphic-eq" size={18} />
        <select
          aria-label="Spotify Connect device"
          value={t.deviceId}
          disabled={t.busy || !t.devices.length}
          onChange={(event) =>
            void t.command(
              "transfer",
              { play: !!t.playback?.playing },
              event.target.value,
            )
          }
        >
          {!t.deviceId && (
            <option value="">
              {tr(t.devices.length ? "Choose output" : "No available devices")}
            </option>
          )}
          {t.devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
              {d.id === t.sdkId ? " · This computer" : ""}
            </option>
          ))}
        </select>
      </label>
      {t.deviceNotice && <p className="muted">{t.deviceNotice}</p>}
      <div className="sp-links">
        <button className="chip" onClick={() => void t.refresh(true)}>
          Find devices
        </button>
        <button
          className="chip"
          onClick={() =>
            void window.music
              .spotifySetup("device")
              .catch((e) => t.setError(String(e)))
          }
        >
          Open Spotify on this device
        </button>
      </div>
      {t.deviceNotice && (
        <div className="sp-form">
          <strong>Use this computer’s browser for audio</strong>
          <p>
            Enable audio once in the protected browser receiver, keep its tab
            open and select Nothing Music · browser. Playback controls stay
            here.
          </p>
          <div className="sp-links">
            <button
              className="secondary"
              disabled={starting}
              onClick={async () => {
                setStarting(true);
                try {
                  await window.music.spotifyBrowserReceiver(true);
                  setReceiver(true);
                  await t.refresh(true);
                } catch (e) {
                  t.setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setStarting(false);
                }
              }}
            >
              {receiver ? "Reopen audio receiver" : "Enable browser audio"}
            </button>
            <button
              className="chip"
              disabled={starting}
              onClick={async () => {
                try {
                  await window.music.spotifyBrowserReceiver(false);
                  setReceiver(false);
                  await t.refresh(true);
                } catch (e) {
                  t.setError(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              Stop receiver
            </button>
          </div>
        </div>
      )}
      {chosen?.volume != null && (
        <label className="sp-volume">
          <Icon name="volume-up-filled" size={16} />
          {tr("Device volume")}
          <Slider
            label="Spotify device volume"
            value={chosen.volume}
            max={100}
            step={1}
            change={(percent) => void t.command("volume", { percent })}
            disabled={t.busy}
          />
        </label>
      )}
    </section>
  );
}
