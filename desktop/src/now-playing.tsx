// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import "./lyrics-stage.css";
import { parseLyrics } from "../../mobile/src/modules/lyric/helpers/parser";
import type { VinylPalette } from "../../mobile/src/modules/vinyl-visuals/palette";
import { tr } from "./language";
import { isReactiveBackground, type VinylBackground } from "../../mobile/src/modules/vinyl-visuals";
import { resolveBackground, VinylBackdrop } from "./vinyl-background";
import { Player } from "./player";
import { RecordGrooves } from "./record-grooves";
import { FadingArtwork } from "./fading-artwork";
import { clock, coverURL, save, stored, type Track } from "./types";
import { frequencies, presets, defaultEffects } from "./effects";
import { Icon, IconButton, Sheet, Action } from "./ui";
export type Appearance = {
  bodyFont: string;
  palette: string;
  tapArt: boolean;
  square: boolean;
  background: string;
  panel: string;
  theme: string;
  accent: string;
  font: string;
  design: string;
  fast: boolean;
  atmosphere: boolean;
  vinylBackground: VinylBackground | null;
  controlsAtBottom: boolean;
  wave: boolean;
  center: boolean;
};
export const defaultAppearance: Appearance = {
  bodyFont: "Geist",
  palette: "",
  tapArt: true,
  square: false,
  background: "",
  panel: "",
  theme: "system",
  accent: "#d71921",
  font: "NType",
  design: "Vinyl",
  fast: false,
  atmosphere: false,
  vinylBackground: null,
  controlsAtBottom: false,
  wave: false,
  center: false,
};
type Props = {
  p: Player;
  palette: VinylPalette;
  appearance: Appearance;
  version: number;
  onBack: () => void;
  onQueue: () => void;
  onMenu: (track: Track) => void;
  onFav: (track: Track) => void;
  onEffects: () => void;
  onAppearance: () => void;
  onBackgrounds: () => void;
  onArtist: (name: string) => void;
  onAlbum: (name: string) => void;
  openSleep: () => void;
};
export function Disc({
  hash,
  version = 0,
}: {
  hash?: string;
  version?: number;
}) {
  return (
    <div className="disc">
      <div className="label">
        <Icon name="glyph-music" size={57} />
        {hash && (
          <FadingArtwork src={coverURL(hash, version) + "&record=1"} fallback="" />
        )}
      </div>
      <svg aria-hidden="true" viewBox="0 0 768 768">
        <g fill="none" stroke="white" strokeWidth="3" opacity=".075">
          {[264, 304, 344].map((r) => (
            <circle key={r} cx="384" cy="384" r={r} />
          ))}
        </g>
        {!hash && <path d="M384 193v24" stroke="white" strokeWidth="2" />}
        <circle
          cx="384"
          cy="384"
          r="12"
          fill="var(--bg)"
          stroke="#c8c8c8"
          strokeWidth="6"
        />
      </svg>
      {!hash && <RecordGrooves />}
    </div>
  );
}
const waveCache = new Map<string, number[]>();
function Wave({
  track,
  time,
  duration,
}: {
  track: Track;
  time: number;
  duration: number;
}) {
  const [bars, setBars] = useState<number[]>([]);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    setBars(waveCache.get(track.hash) ?? []);
    async function read() {
      if (
        waveCache.has(track.hash) ||
        track.size > 80 * 1024 * 1024 ||
        (track.duration ?? 0) > 1200
      )
        return;
      const response = await fetch("/audio/" + track.hash, {
        signal: abort.signal,
      });
      if (!response.ok) return;
      const data = await response.arrayBuffer();
      if (!active) return;
      const ctx = new OfflineAudioContext(1, 1, 12000);
      const buffer = await ctx.decodeAudioData(data);
      if (!active) return;
      const samples = buffer.getChannelData(0),
        step = Math.max(1, Math.floor(samples.length / 90));
      const peaks = [];
      for (let i = 0; i < 90; i++) {
        let peak = 0;
        for (let j = i * step; j < (i + 1) * step && j < samples.length; j += 4)
          peak = Math.max(peak, Math.abs(samples[j]));
        peaks.push(peak);
      }
      if (waveCache.size >= 24)
        waveCache.delete(waveCache.keys().next().value!);
      waveCache.set(track.hash, peaks);
      setBars(peaks);
    }
    void read().catch(() => {});
    return () => {
      active = false;
      abort.abort();
    };
  }, [track.hash]);
  return bars.length ? (
    <svg
      viewBox="0 0 270 40"
      preserveAspectRatio="none"
      className="wave"
      aria-hidden="true"
    >
      {bars.map((v, i) => (
        <rect
          key={i}
          x={i * 3}
          y={20 - v * 19}
          width="2"
          height={Math.max(1, v * 38)}
          fill={i / 90 < time / duration ? "var(--accent)" : "var(--muted)"}
        />
      ))}
    </svg>
  ) : null;
}
export function NowPlaying(props: Props) {
  const { p, appearance: a } = props;
  const t = p.track;
  const record = useRef<HTMLDivElement>(null);
  const rotating = useRef<HTMLDivElement>(null);
  const [lyrics, setLyricsVisible] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [narrowStage, setNarrowStage] = useState(false);
  useEffect(() => {
    const stage = root.current;
    if (!stage) return;
    const measure = () => setNarrowStage(stage.clientWidth < 900);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [!!t]);
  const showLyrics = lyrics && !!t;
  const [options, setOptions] = useState(false);
  const [lyric, setLyric] = useState("");
  const [editLyrics, setEditLyrics] = useState(false);
  const [draft, setDraft] = useState("");
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [lyricError, setLyricError] = useState("");
  const drag = useRef<{ angle: number; time: number; distance: number } | null>(
    null,
  );
  const period = a.fast ? 1.8 : 24;
  useEffect(() => {
    let frame = 0;
    function update() {
      if (rotating.current)
        rotating.current.style.transform =
          "rotate(" + (((p.audio.currentTime / period) * 360) % 360) + "deg)";
      if (p.playing) frame = requestAnimationFrame(update);
    }
    update();
    return () => cancelAnimationFrame(frame);
  }, [p.playing, p.time, p.track?.hash, period, lyrics, a.design]);
  useLayoutEffect(() => {
    if (!showLyrics || !t) return;
    let current = true;
    setLoadingLyrics(true);
    setLyric("");
    setLyricError("");
    void window.music
        .lyrics(t.hash)
        .then((text) => {
          if (current) setLyric(text ?? "");
        })
        .catch((e) => {
          if (current) setLyricError(String(e));
        })
        .finally(() => {
          if (current) setLoadingLyrics(false);
        });
    return () => {
      current = false;
    };
  }, [t?.hash, showLyrics]);
  const provider = stored<import("./providers").Provider | null>(
    "lyricProvider",
    null,
  );
  const lines = useRef<HTMLDivElement>(null);
  const parsed = useMemoLyrics(lyric);
  const active = Array.isArray(parsed)
    ? parsed.findLastIndex((l) => l.timeMS <= p.time * 1000)
    : -1;
  useEffect(() => {
    const list = lines.current;
    const line = list?.children[active];
    if (!showLyrics || !list || !(line instanceof HTMLElement)) return;
    list.scrollTo({
      top: line.offsetTop - (list.clientHeight - line.offsetHeight) * 0.42,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [active, showLyrics, lyric]);
  if (!t)
    return (
      <div className="empty">
        <Disc />
        <h2>{tr("Nothing queued")}</h2>
        <button className="capsule" onClick={props.onBack}>
          {tr("Browse library")}
        </button>
      </div>
    );
  const angle = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.atan2(
      e.clientY - r.top - r.height / 2,
      e.clientX - r.left - r.width / 2,
    );
  };
  const mode = resolveBackground(
    a.design === "Vinyl" ? a.vinylBackground : null,
    a.atmosphere,
  );
  const reactive = isReactiveBackground(mode);
  const art = coverURL(t.hash, props.version);
  const bottomControls = a.controlsAtBottom || (showLyrics && narrowStage);
  return (
    <div
      ref={root}
      className={[
        "now",
        showLyrics && "lyrics-open",
        mode === "atmosphere" && "atmosphere",
        reactive && "reactive-vinyl",
        bottomControls && "controls-bottom",
      ].filter(Boolean).join(" ")}
    >
      {mode === "atmosphere" && <div className="atmosphere-wash" aria-hidden="true"><FadingArtwork src={art} /></div>}
      <div
        className={
          "art-area design-" + a.design.replaceAll(" ", "-").toLowerCase()
        }
      >
        <section className="lyric-reveal" id="playback-lyrics" aria-label={tr("Lyrics")} inert={!showLyrics} aria-hidden={!showLyrics}>
          <div className="lyric-lines" ref={lines} tabIndex={showLyrics ? 0 : -1} role="region" aria-label={tr("Lyrics")}>
            {Array.isArray(parsed) ? (
              parsed.map((line, i) => (
                <button
                  key={i}
                  aria-current={i === active ? "true" : undefined}
                  className={i === active ? "lit" : ""}
                  onClick={() => p.seek(line.timeMS / 1000)}
                >
                  {line.words.map((w) => w.word).join("")}
                </button>
              ))
            ) : parsed ? (
              parsed.split(/\r?\n/).map((line, i) => <p key={i} className="lyric-verse">{line || "\u00a0"}</p>)
            ) : (
              <p>{loadingLyrics ? "…" : lyricError || tr("No lyrics for this track.")}</p>
            )}
          </div>
          <div className="lyric-actions">
            {provider && (
              <button
                className="chip"
                onClick={async () => {
                  try {
                    const text = await window.music.providerLyrics(
                      t.id,
                      provider,
                    );
                    if (!text) throw Error("No lyrics found.");
                    setDraft(text);
                    setEditLyrics(true);
                  } catch (e) {
                    setLyricError(String(e));
                  }
                }}
              >
                {tr("Look up lyrics")}
              </button>
            )}
            <button
              className="chip"
              onClick={() => {
                setDraft(lyric);
                setEditLyrics(true);
              }}
            >
              {tr("Edit lyrics")}
            </button>
          </div>
        </section>
        {a.design === "Plain" || a.design === "Immersive" ? (
          <button
            className="cover-art"
            onClick={() => {
              if (a.tapArt) p.toggle();
            }}
            aria-label="Toggle playback"
          >
            <FadingArtwork src={art} />
          </button>
        ) : (
          <>
            <div
              ref={record}
              className="record-touch"
              role="slider"
              tabIndex={0}
              aria-label="Vinyl seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(p.duration)}
              aria-valuenow={Math.round(p.time)}
              onKeyDown={(e) => {
                if (["ArrowRight", "ArrowLeft"].includes(e.key)) {
                  e.preventDefault();
                  p.seek(p.time + (e.key === "ArrowRight" ? 5 : -5));
                }
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = {
                  angle: angle(e),
                  time: p.audio.currentTime,
                  distance: 0,
                };
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                const next = angle(e);
                const delta = Math.atan2(
                  Math.sin(next - d.angle),
                  Math.cos(next - d.angle),
                );
                d.angle = next;
                d.distance += Math.abs(delta);
                d.time = Math.min(
                  p.duration,
                  Math.max(0, d.time + (delta / (2 * Math.PI)) * period),
                );
                if (d.distance > 0.025) p.seek(d.time);
              }}
              onPointerUp={() => {
                const d = drag.current;
                drag.current = null;
                if (a.tapArt && d && d.distance < 0.025) p.toggle();
              }}
              onPointerCancel={() => (drag.current = null)}
            >
              <div ref={rotating}>
                <Disc hash={t.hash} version={props.version} />
              </div>
              <RecordGrooves />
            </div>
            {a.design === "Vinyl legacy" && (
              <div className="cover sleeve"><FadingArtwork src={art} /></div>
            )}
          </>
        )}
      </div>
      {reactive && (
        <VinylBackdrop palette={props.palette} mode={mode} player={p} playing={p.playing} record={record} artwork={art + "&record=1"} />
      )}
      <div className={"player-info " + (a.center ? "centered" : "")}>
        <div className="meta">
          <div>
            <h1 title={t.title}>{t.title}</h1>
            <div className="track-credits">
              <button className="link" title={t.artist} onClick={() => props.onArtist(t.artist)}>
                {t.artist || "Unknown artist"}
              </button>
              {t.album && (
                <button
                  className="link muted"
                  title={t.album}
                  onClick={() => props.onAlbum(t.album)}
                >
                  {t.album}
                </button>
              )}
            </div>
          </div>
          <IconButton
            icon={t.favourite ? "favorite-filled" : "favorite"}
            label="Favourite track"
            active={t.favourite}
            onClick={() => props.onFav(t)}
          />
          <IconButton
            icon="more-vert"
            label="Track actions"
            onClick={() => props.onMenu(t)}
          />
        </div>
        <div className="seek-block">
          {a.wave && <Wave track={t} time={p.time} duration={p.duration} />}
          <input
            aria-label="Seek"
            style={{ "--progress": `${p.duration > 0 ? Math.min(100, Math.max(0, p.time / p.duration * 100)) : 0}%` } as React.CSSProperties}
            type="range"
            min="0"
            max={p.duration || 1}
            step=".05"
            value={p.time}
            onChange={(e) => p.seek(+e.target.value)}
          />
          <div className="times">
            <span>{clock(p.time)}</span>
            <span>{clock(p.duration)}</span>
          </div>
          {bottomControls && (
            <div className="bar-volume">
              <IconButton
                icon={p.volume === 0 ? "volume-off" : p.volume < 0.5 ? "volume-low" : "volume-high"}
                label={p.volume === 0 ? "Unmute" : "Mute"}
                onClick={() => p.toggleMute()}
                size={17}
              />
              <input
                aria-label={tr("Volume")}
                aria-valuetext={`${Math.round(p.volume * 100)}%`}
                title={`${tr("Volume")} · ${Math.round(p.volume * 100)}%`}
                type="range"
                min="0"
                max="100"
                step="1"
                value={Math.round(p.volume * 100)}
                style={{ "--progress": `${p.volume * 100}%` } as React.CSSProperties}
                onChange={(e) => p.setVolume(e.currentTarget.valueAsNumber / 100)}
              />
            </div>
          )}
        </div>
        <div className="transport">
          <IconButton
            icon="shuffle"
            active={p.queue.shuffle}
            label="Shuffle queue"
            onClick={() => p.shuffle()}
          />
          <IconButton
            icon="skip-previous-filled"
            size={36}
            label="Previous track"
            onClick={() => p.next(-1)}
          />
          <IconButton
            icon={p.playing ? "pause-filled" : "play-arrow-filled"}
            size={42}
            label={p.playing ? "Pause" : "Play"}
            cls="play-large"
            onClick={() => p.toggle()}
          />
          <IconButton
            icon="skip-next-filled"
            size={36}
            label="Next track"
            onClick={() => p.next(1)}
          />
          <IconButton
            icon={p.queue.repeat === "one" ? "repeat-one" : "repeat"}
            active={p.queue.repeat !== "off"}
            label={"Repeat: " + p.queue.repeat}
            onClick={() => p.repeat()}
          />
        </div>
        <div className="player-bottom">
          <IconButton
            cls="round"
            icon="keyboard-arrow-down"
            label="Back to library"
            onClick={props.onBack}
          />
          <div className="pill">
            <IconButton
              icon="timer"
              active={!!p.sleep}
              label="Sleep timer"
              onClick={props.openSleep}
            />
            <button type="button" className={"icon" + (showLyrics ? " selected" : "")}
              aria-label={tr("Lyrics")} title={tr("Lyrics")} aria-controls="playback-lyrics"
              aria-expanded={showLyrics}
              onClick={() => setLyricsVisible(!showLyrics)}><Icon name="lyrics" size={22} /></button>
            <IconButton
              icon="view-agenda"
              label="Upcoming"
              onClick={props.onQueue}
            />
            <IconButton
              icon="more-horiz"
              label="Playback options"
              onClick={() => setOptions(true)}
            />
          </div>
        </div>
      </div>
      {options && (
        <Sheet title="Playback options" close={() => setOptions(false)}>
          <p className="muted">
            {tr("Playing from")} {p.queue.from}
          </p>
          <label>
            {tr("Volume")}
            <input
              type="range"
              min="0"
              max="1"
              step=".01"
              value={p.volume}
              onChange={(e) => p.setVolume(+e.target.value)}
            />
          </label>
          <label>
            Playback delay · {p.delay}s
            <input
              type="range"
              min="0"
              max="10"
              step=".5"
              value={p.delay}
              onChange={(e) => {
                p.delay = +e.target.value;
                save("playbackDelay", p.delay);
                p.emit();
              }}
            />
          </label>
          <Action
            icon="graphic-eq"
            onClick={() => {
              setOptions(false);
              props.onEffects();
            }}
          >
            Audio effects
          </Action>
          <Action
            icon="mist"
            onClick={() => {
              setOptions(false);
              props.onBackgrounds();
            }}
          >
            Playback background
          </Action>
          <Action
            icon="format-paint"
            onClick={() => {
              setOptions(false);
              props.onAppearance();
            }}
          >
            Appearance
          </Action>
        </Sheet>
      )}
      {editLyrics && (
        <Sheet title="Edit lyrics" close={() => setEditLyrics(false)}>
          <textarea
            aria-label="Lyrics text"
            rows={10}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="buttons">
            <button
              onClick={async () => {
                try {
                  const text = await window.music.pickLyrics();
                  if (text !== undefined) setDraft(text);
                } catch (e) {
                  setLyricError(String(e));
                }
              }}
            >
              {tr("Import lyrics")}
            </button>
            <button
              className="primary"
              onClick={async () => {
                try {
                  await window.music.setLyrics(t.hash, draft);
                  setLyric(draft);
                  setEditLyrics(false);
                } catch (e) {
                  setLyricError(String(e));
                }
              }}
            >
              {tr("Save")}
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
function useMemoLyrics(text: string) {
  return useMemo(() => parseLyrics(text), [text]);
}
export function Equalizer({ p }: { p: Player }) {
  const e = p.effects;
  const bands =
    e.preset === "Custom" ? e.bands : (presets[e.preset] ?? presets.Flat);
  return (
    <>
      <label className="setting">
        {tr("Equaliser")}
        <input
          type="checkbox"
          checked={e.enabled}
          onChange={(ev) => p.setEffects({ ...e, enabled: ev.target.checked })}
        />
      </label>
      <label className="setting">
        {tr("Preset")}
        <select
          value={e.preset}
          onChange={(ev) =>
            p.setEffects({
              ...e,
              preset: ev.target.value,
              enabled: true,
              bands: [...bands],
            })
          }
        >
          {[...Object.keys(presets), "Custom"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <div className="eq-graph">
        <svg
          viewBox="0 0 320 90"
          preserveAspectRatio="none"
          aria-label="Equaliser band levels"
        >
          <path d="M0 45h320" stroke="var(--line)" />
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
            points={bands
              .map((v, i) => 8 + i * 76 + "," + (45 - v * 2.6))
              .join(" ")}
          />
        </svg>
      </div>
      <div className="bands">
        {frequencies.map((hz, i) => (
          <label key={hz}>
            <span>
              {hz >= 1000 ? hz / 1000 + "k" : hz}
              {tr("Hz")}
            </span>
            <input
              aria-label={hz + " Hz"}
              type="range"
              min="-10"
              max="10"
              step=".5"
              value={bands[i]}
              onChange={(ev) => {
                const next = [...bands];
                next[i] = +ev.target.value;
                p.setEffects({
                  ...e,
                  enabled: true,
                  preset: "Custom",
                  bands: next,
                });
              }}
            />
            <small>
              {bands[i]}
              {tr("dB")}
            </small>
          </label>
        ))}
      </div>
      {(["speed", "pitch"] as const).map((key) => (
        <label className="setting slider" key={key}>
          {key === "speed" ? "Playback speed" : "Pitch"} · {e[key].toFixed(2)}×
          <input
            type="range"
            min=".25"
            max="2"
            step=".05"
            value={e[key]}
            onChange={(ev) => p.setEffects({ ...e, [key]: +ev.target.value })}
          />
        </label>
      ))}
      <label className="setting">
        {tr("ReplayGain")}
        <input
          type="checkbox"
          checked={e.replay}
          onChange={(ev) => p.setEffects({ ...e, replay: ev.target.checked })}
        />
      </label>
      {e.replay &&
        (["tagged", "untagged"] as const).map((key) => (
          <label className="setting slider" key={key}>
            {key === "tagged"
              ? "Preamp with ReplayGain tags"
              : "Preamp without tags"}{" "}
            · {e[key]}
            {tr("dB")}
            <input
              type="range"
              min="-15"
              max="15"
              step=".5"
              value={e[key]}
              onChange={(ev) => p.setEffects({ ...e, [key]: +ev.target.value })}
            />
          </label>
        ))}
      <label className="setting">
        {tr("Restore volume")}
        <input
          type="checkbox"
          checked={p.restoreVolume}
          onChange={(ev) => {
            p.restoreVolume = ev.target.checked;
            save("restoreVolume", p.restoreVolume);
            p.emit();
          }}
        />
      </label>
      <button
        className="chip"
        onClick={() => p.setEffects({ ...defaultEffects })}
      >
        {tr("Reset audio effects")}
      </button>
    </>
  );
}
