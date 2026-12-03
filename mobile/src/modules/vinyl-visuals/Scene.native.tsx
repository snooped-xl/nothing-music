// SPDX-License-Identifier: AGPL-3.0-only
import { memo, useId, useState } from "react";
import Svg, {
  Defs,
  G,
  LinearGradient,
  Path,
  Pattern,
  RadialGradient,
  Stop,
} from "react-native-svg";
import type { Gradient, Mark, Texture, VinylSceneOptions } from "./geometry";
import { buildVinylScene, createSpectrumFaceCache } from "./index";

const ScenePath = memo(function ScenePath({
  d,
  fill,
  stroke,
  strokeWidth,
  opacity,
}: Mark) {
  return (
    <Path
      d={d || "M0 0"}
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      opacity={opacity}
    />
  );
});

const SceneTexture = memo(function SceneTexture({
  id,
  width,
  height,
  path,
  colour,
}: Texture) {
  return (
    <Pattern
      id={id}
      patternUnits="userSpaceOnUse"
      x={0}
      y={0}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
    >
      <Path d={path} fill={colour} />
    </Pattern>
  );
});

const SceneGradient = memo(
  function SceneGradient({ gradient: g }: { gradient: Gradient }) {
    const stops = g.stops.map(([offset, color, opacity], i) => (
      <Stop key={i} offset={offset} stopColor={color} stopOpacity={opacity} />
    ));
    return g.kind === "radial" ? (
      <RadialGradient
        id={g.id}
        gradientUnits="userSpaceOnUse"
        cx={g.x}
        cy={g.y}
        rx={g.r}
        ry={g.r}
      >
        {stops}
      </RadialGradient>
    ) : (
      <LinearGradient
        id={g.id}
        gradientUnits="userSpaceOnUse"
        x1={g.x}
        y1={g.y}
        x2={g.x2}
        y2={g.y2}
      >
        {stops}
      </LinearGradient>
    );
  },
  (prev, next) => {
    const a = prev.gradient,
      b = next.gradient;
    if (
      a.kind !== b.kind ||
      a.id !== b.id ||
      a.x !== b.x ||
      a.y !== b.y ||
      a.stops.length !== b.stops.length
    )
      return false;
    if (a.kind === "radial" && b.kind === "radial" && a.r !== b.r) return false;
    if (
      a.kind === "linear" &&
      b.kind === "linear" &&
      (a.x2 !== b.x2 || a.y2 !== b.y2)
    )
      return false;
    return a.stops.every(([position, colour, opacity], i) => {
      const stop = b.stops[i]!;
      return position === stop[0] && colour === stop[1] && opacity === stop[2];
    });
  },
);

export const VinylScene = memo(function VinylScene(options: VinylSceneOptions) {
  const prefix = useId();
  const [spectrumFace] = useState(createSpectrumFaceCache);
  const scene = buildVinylScene(
    options,
    "nm-v" + prefix,
    options.preview ? undefined : spectrumFace,
  );
  return (
    <Svg
      nativeID={options.preview ? undefined : "nothing-music-live-vinyl"}
      width={options.width}
      height={options.height}
      viewBox={scene.viewBox}
      preserveAspectRatio="none"
      pointerEvents="none"
      accessible={false}
    >
      <Defs>
        {scene.gradients.map((g) => (
          <SceneGradient key={g.id} gradient={g} />
        ))}
        {scene.textures.map((texture) => (
          <SceneTexture key={texture.id} {...texture} />
        ))}
      </Defs>
      <G strokeLinecap="round" strokeLinejoin="round">
        {scene.marks.map((p, i) => (
          <ScenePath key={i} {...p} />
        ))}
      </G>
    </Svg>
  );
});
