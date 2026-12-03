// SPDX-License-Identifier: AGPL-3.0-only
/** Reserve a readable text column even on small screens; the record can bleed past the left edge. */
export function lyricLayout(
  width: number,
  diameter: number,
  fontScale: number,
) {
  const lyricWidth = Math.min(
    width * 0.73,
    Math.max(width * 0.54, 195 * Math.min(fontScale, 1.45)),
  );
  const seam = Math.max(0, width - lyricWidth);
  const openSize = Math.min(diameter, Math.max(0, seam * 1.46));
  return {
    seam,
    lyricWidth,
    shift: seam + Math.min(8, openSize * 0.05) - openSize / 2 - width / 2,
    scale: diameter > 0 ? openSize / diameter : 1,
  };
}
