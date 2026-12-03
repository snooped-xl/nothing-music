// SPDX-License-Identifier: AGPL-3.0-only

// Coordinates use the same 768-unit pressing on both platforms.
export const VINYL_GROOVES = [
  { radius: 264, period: 17000, phase: -20, direction: 1, inks: [0, 1, 2] },
  { radius: 304, period: 23500, phase: 101, direction: -1, inks: [1, 2, 0] },
  { radius: 344, period: 31000, phase: 212, direction: 1, inks: [2, 0, 1] },
] as const;

export const GROOVE_STOPS = [0, 0.32, 0.68, 1] as const;
