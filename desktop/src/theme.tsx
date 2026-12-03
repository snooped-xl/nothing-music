// SPDX-License-Identifier: AGPL-3.0-only
import { useRef } from "react";
import type { Appearance } from "./now-playing";
import { Action } from "./ui";

const paletteVariables: Record<string, string> = {
  primary: "--primary",
  onPrimary: "--on-primary",
  surface: "--bg",
  surfaceContainer: "--panel",
  surfaceDim: "--layer",
  surfaceContainerHigh: "--hover",
  onSurface: "--ink",
  onSurfaceVariant: "--muted",
  outlineVariant: "--line",
  error: "--accent",
};
const colours = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, v]) =>
        typeof v === "string" &&
        /^#(?:[a-f\d]{3}|[a-f\d]{6}|[a-f\d]{8})$/i.test(v),
    ),
  );
};
export function applyPalette(raw: string) {
  let palette: Record<string, string> = {};
  try {
    palette = colours(JSON.parse(raw));
  } catch {}
  for (const [key, variable] of Object.entries(paletteVariables)) {
    if (palette[key])
      document.documentElement.style.setProperty(variable, palette[key]);
    else document.documentElement.style.removeProperty(variable);
  }
}
export function ThemeFiles({
  appearance,
  update,
  report,
}: {
  appearance: Appearance;
  update: (v: Partial<Appearance>) => void;
  report: (s: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  function exportTheme() {
    const css = getComputedStyle(document.documentElement);
    const get = (k: string) => css.getPropertyValue(k).trim();
    let previous = {};
    try {
      previous = colours(JSON.parse(appearance.palette));
    } catch {}
    const theme: Record<string, string> = {
      ...previous,
      ...Object.fromEntries(
        Object.entries(paletteVariables).map(([k, v]) => [k, get(v)]),
      ),
    };
    for (const [key, variable] of Object.entries({
      primaryDim: "--primary",
      onPrimaryVariant: "--on-primary",
      secondary: "--accent",
      secondaryDim: "--accent",
      onSecondary: "--on-primary",
      onSecondaryVariant: "--on-primary",
      errorDim: "--accent",
      onError: "--on-primary",
      onErrorVariant: "--on-primary",
      surfaceBright: "--bg",
      surfaceContainerLowest: "--layer",
      surfaceContainerLow: "--layer",
      surfaceContainerHighest: "--hover",
      outline: "--line",
      inverseSurface: "--ink",
      inverseOnSurface: "--bg",
      placeholder: "--muted",
    }))
      theme[key] ??= get(variable);
    const scheme =
      appearance.theme === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : appearance.theme;
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { name: "Nothing Music", scheme, colors: theme },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "Nothing-Music-theme.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return (
    <>
      <Action icon="upload" onClick={() => file.current?.click()}>
        Import theme
      </Action>
      <Action icon="download" onClick={exportTheme}>
        Export theme
      </Action>
      <input
        hidden
        ref={file}
        type="file"
        accept=".json,.txt"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            if (f.size > 262144) throw Error("Theme file is too large.");
            const t = JSON.parse(await f.text());
            const palette = colours(t.colors);
            if (
              !palette.surface ||
              !palette.onSurface ||
              !["dark", "light"].includes(t.scheme)
            )
              throw Error(
                "Choose a Nothing Music theme with a colour scheme and palette.",
              );
            update({
              theme: t.scheme,
              palette: JSON.stringify(palette),
              background: palette.surface,
              panel: palette.surfaceContainer ?? palette.surface,
              accent: palette.error ?? palette.primary ?? appearance.accent,
            });
          } catch (error) {
            report(String(error));
          }
        }}
      />
    </>
  );
}
