// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { save, stored } from "./types";
const languages = [
  "ar",
  "ca",
  "da",
  "de",
  "el",
  "en",
  "es",
  "fa",
  "fr",
  "hi",
  "id",
  "it",
  "ja",
  "ko",
  "pl",
  "pt-BR",
  "ru",
  "tr",
  "zh-Hans",
];
export const languageNames = languages.map((code) => ({
  code,
  name: new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code,
}));
const key = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replaceAll("favourite", "favorite")
    .replaceAll("equaliser", "equalizer");
let dictionary = new Map<string, string>(),
  job = 0;
export const tr = (v: string) => dictionary.get(key(v)) ?? v;
export function useLanguage() {
  const [language, setLanguage] = useState(stored("language", "system"));
  const [, ready] = useState(0);
  useEffect(() => {
    const current = ++job;
    const system = navigator.language;
    let code =
      language === "system"
        ? (languages.find((x) => x === system) ??
          languages.find((x) => x.startsWith(system.split("-")[0])) ??
          "en")
        : language;
    if (!languages.includes(code)) code = "en";
    async function load() {
      const map = new Map<string, string>();
      if (code !== "en") {
        const [en, local] = await Promise.all(
          ["en", code].map((k) =>
            fetch("/translations/" + k + ".json").then((r) => r.json()),
          ),
        );
        function walk(
          base: Record<string, unknown>,
          translated: Record<string, unknown>,
        ) {
          for (const [field, en] of Object.entries(base)) {
            const value = translated?.[field];
            if (
              typeof en === "string" &&
              typeof value === "string" &&
              !/[{$]/.test(value)
            )
              map.set(key(en), value);
            else if (
              en &&
              typeof en === "object" &&
              value &&
              typeof value === "object"
            )
              walk(
                en as Record<string, unknown>,
                value as Record<string, unknown>,
              );
          }
        }
        walk(en, local);
      }
      if (current === job) {
        dictionary = map;
        document.documentElement.lang = code;
        document.documentElement.dir = ["ar", "fa"].includes(code)
          ? "rtl"
          : "ltr";
        ready((n) => n + 1);
      }
    }
    void load().catch(() => {});
  }, [language]);
  return {
    language,
    setLanguage: (value: string) => {
      save("language", value);
      setLanguage(value);
    },
  };
}
