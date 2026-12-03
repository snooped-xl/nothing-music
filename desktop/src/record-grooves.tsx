// SPDX-License-Identifier: AGPL-3.0-only
import { useId, type CSSProperties } from "react";
import { GROOVE_STOPS, VINYL_GROOVES } from "../../mobile/src/modules/vinyl-visuals/grooves";
import "./record-grooves.css";

const INKS = ["var(--sleeve-primary, #a4b6be)", "var(--sleeve-secondary, #798c96)", "var(--sleeve-tertiary, #c4cbd0)"] as const;

export function RecordGrooves() {
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return <div className="record-grooves" aria-hidden="true">
    {VINYL_GROOVES.map(({ radius, period, phase, direction, inks }) => {
      const id = prefix + "-groove-" + radius;
      const stops = [inks[0], inks[1], inks[2], inks[0]];
      return <svg key={radius} className="record-groove" viewBox="0 0 768 768" style={{
        "--phase": phase + "deg", animationDuration: period + "ms", animationDirection: direction < 0 ? "reverse" : "normal",
      } as CSSProperties}>
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={384 - radius} y1={384} x2={384 + radius} y2={384}>
            {GROOVE_STOPS.map((stop, i) => <stop key={stop} offset={stop}
              style={{ stopColor: INKS[stops[i]!] }} />)}
          </linearGradient>
        </defs>
        <circle cx="384" cy="384" r={radius} fill="none" stroke={'url(#' + id + ')'} strokeWidth="4" />
      </svg>;
    })}
  </div>;
}
