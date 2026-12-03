// SPDX-License-Identifier: AGPL-3.0-only
import { memo, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  createVinylPeakMeter,
  isReactiveBackground,
  isVinylBackground,
  SILENT_VINYL_FRAME,
  VINYL_BACKGROUNDS,
  vinylSceneSvg,
  type VinylBackground,
} from "../../mobile/src/modules/vinyl-visuals";
import { paintVinylScene } from "../../mobile/src/modules/vinyl-visuals/Scene.dom";
import {
  type VinylPalette,
} from "../../mobile/src/modules/vinyl-visuals/palette";
import { sleeveTransition } from "../../mobile/src/modules/vinyl-visuals/sleeve-transition";
import { FadingArtwork } from "./fading-artwork";
import { useCoverPalette } from "./sleeve";
import { tr } from "./language";
import type { Player } from "./player";

export function resolveBackground(saved: unknown, atmosphere: boolean): VinylBackground {
  return isVinylBackground(saved) ? saved : atmosphere ? "atmosphere" : "none";
}

const Thumbnail = memo(function Thumbnail({ mode, palette }: { mode: VinylBackground; palette?: VinylPalette }) {
  const url = useMemo(() => "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
    vinylSceneSvg({ mode, width: 192, height: 98, cx: 96, cy: 48, radius: 28, preview: true, palette }),
  ), [mode, palette]);
  return <img src={url} alt="" draggable={false} />;
});

export function BackgroundPicker({ vinyl, value, artwork, onSelect }: {
  vinyl: boolean;
  artwork?: string | null;
  value: VinylBackground;
  onSelect(mode: VinylBackground): void;
}) {
  const palette = useCoverPalette(artwork);
  return (
    <fieldset className="vinyl-background-picker" aria-label={tr("Playback background")}>
      <div className="vinyl-background-options">
        {VINYL_BACKGROUNDS.filter(({ id }) => vinyl || !isReactiveBackground(id)).map(({ id, label }) => (
          <label key={id} className={"vinyl-choice" + (isReactiveBackground(id) ? "" : " baseline")}>
            <input type="radio" name="playback-background" value={id} checked={value === id} onChange={() => onSelect(id)} />
            <Thumbnail mode={id} palette={palette} />
            <span className="vinyl-choice-label">{tr(label)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function VinylBackdrop({ mode, player, playing, record, artwork, palette }: {
  mode: VinylBackground;
  player: Player;
  playing: boolean;
  record: RefObject<HTMLDivElement | null>;
  artwork: string;
  palette: VinylPalette;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const audio = player.audio;
  const phase = useRef(0);
  const [colours] = useState(() => sleeveTransition(palette));
  const idlePaint = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    colours.set(palette, performance.now(), reduce ? 0 : undefined);
    let tick = 0;
    function paint() {
      idlePaint.current?.();
      if (performance.now() < colours.until()) tick = requestAnimationFrame(paint);
    }
    paint();
    return () => cancelAnimationFrame(tick);
  }, [colours, palette]);
  useLayoutEffect(() => {
    const stage = svg.current;
    const disc = record.current;
    if (!stage || !disc) return;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let frameId = 0;
    let lastPaint = -Infinity;
    let lastSample = performance.now();
    let geometry = { width: 0, height: 0, cx: 0, cy: 0, radius: 0 };
    let meter: ReturnType<Player["openSpectrum"]> | undefined;
    const peaks = createVinylPeakMeter();
    function draw() {
      if (geometry.radius <= 0) return;
      const frame = meter?.read() ?? SILENT_VINYL_FRAME;
      const now = performance.now();
      if (meter && frame.level > 0.009)
        phase.current += Math.min(0.1, (now - lastSample) / 1000);
      lastSample = now;
      const time = phase.current;
      paintVinylScene(stage!, {
        mode, ...geometry, time, palette: colours.sample(now),
        frame: mode === "spectrum" && meter ? peaks.update(frame, audio.currentTime) : frame,
      });
      if (wash.current) {
        wash.current.style.opacity = String(0.32 + frame.level * 0.24);
        const travel = 1 + 1.8 * frame.bass;
        wash.current.style.transform = `translate(${Math.sin(time * 0.19) * travel}%, ${Math.cos(time * 0.15) * travel}%) scale(1.08)`;
      }
    }
    idlePaint.current = () => { if (!meter) draw(); };
    function measure() {
      const area = stage!.getBoundingClientRect();
      const recordBox = disc!.getBoundingClientRect();
      geometry = {
        width: area.width, height: area.height,
        cx: recordBox.x - area.x + recordBox.width / 2,
        cy: recordBox.y - area.y + recordBox.height / 2,
        radius: recordBox.width / 2,
      };
      draw();
    }
    function animate(now: number) {
      if (now - lastPaint >= 1000 / 30 - 1) {
        draw();
        lastPaint = now;
      }
      frameId = requestAnimationFrame(animate);
    }
    function stop() {
      cancelAnimationFrame(frameId);
      meter?.close();
      meter = undefined;
      peaks.reset();
    }
    function restart() {
      stop();
      if (!document.hidden && !reducedMotion.matches && playing) {
        try {
          meter = player.openSpectrum();
        } catch {
          // Keep the still composition usable on systems without Web Audio analysis.
        }
        if (meter) frameId = requestAnimationFrame(animate);
      }
      measure();
    }
    // Position can animate even when the disc stays at its maximum width.
    let positionFrame = 0;
    function followDisc() {
      measure();
      positionFrame = requestAnimationFrame(followDisc);
    }
    function discTransition(e: TransitionEvent) {
      if (e.target !== disc || e.propertyName !== "left") return;
      cancelAnimationFrame(positionFrame);
      if (e.type === "transitionrun") followDisc();
      else measure();
    }
    const transitionEvents = ["transitionrun", "transitioncancel", "transitionend"] as const;
    for (const name of transitionEvents) disc.addEventListener(name, discTransition);
    const resize = new ResizeObserver(measure);
    resize.observe(stage);
    resize.observe(disc);
    // A layout switch can move a size-capped record without resizing the record or stage.
    if (disc.parentElement) resize.observe(disc.parentElement);
    restart();
    document.addEventListener("visibilitychange", restart);
    reducedMotion.addEventListener("change", restart);
    return () => {
      stop();
      resize.disconnect();
      cancelAnimationFrame(positionFrame);
      for (const name of transitionEvents) disc.removeEventListener(name, discTransition);
      idlePaint.current = null;
      document.removeEventListener("visibilitychange", restart);
      reducedMotion.removeEventListener("change", restart);
    };
  }, [mode, player, playing, record, audio, colours]);
  return (
    <div className="vinyl-landscape" data-mode={mode} aria-hidden="true">
      {mode === "drift" && <div className="vinyl-wash" ref={wash}><FadingArtwork src={artwork} /></div>}
      <svg ref={svg} className="vinyl-stage" focusable="false" />
    </div>
  );
}
