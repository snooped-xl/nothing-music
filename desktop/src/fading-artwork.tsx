// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef } from "react";
import { PLAYBACK_FADE_IN_MS } from "../../mobile/src/modules/vinyl-visuals/playback-colours";

/** Hold the visible sleeve until its replacement has decoded, even across rapid skips. */
export function FadingArtwork({ src, fallback = "/music-glyph.png" }: { src: string; fallback?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const stack = ref.current;
    if (!stack) return;
    let current = true;
    const cover = new Image();
    cover.alt = "";
    cover.draggable = false;
    cover.decoding = "async";
    async function swap() {
      let visible = true;
      cover.src = src;
      try { await cover.decode(); }
      catch {
        visible = false;
        if (fallback && fallback !== src) {
          cover.src = fallback;
          try { await cover.decode(); visible = true; } catch { /* Leave the empty-disc glyph visible. */ }
        }
      }
      if (!current || !stack) return;
      const previous = Array.from(stack.children);
      const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : PLAYBACK_FADE_IN_MS;
      if (visible) {
        stack.append(cover);
        const fade = cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: "ease-in-out" });
        fade.onfinish = () => previous.forEach(image => image.remove());
      } else {
        for (const image of previous) {
          const opacity = getComputedStyle(image).opacity;
          const fade = image.animate([{ opacity }, { opacity: 0 }], { duration, fill: "forwards" });
          fade.onfinish = () => image.remove();
        }
      }
    }
    void swap();
    return () => { current = false; };
  }, [src, fallback]);
  return <span className="fading-artwork" ref={ref} aria-hidden="true" />;
}
