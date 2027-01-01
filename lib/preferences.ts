"use client";

import { useEffect, useSyncExternalStore } from "react";

export const languages = ["English", "Yoruba", "Hausa", "Igbo"] as const;
export type Language = (typeof languages)[number];
const key = "farmhack-language";
const eventName = "farmhack-language-change";
// Some browsers block storage. The choice then lasts until the page is reloaded.
let unsaved: Language | null = null;

function read(): Language {
  if (typeof window === "undefined") return "English";
  if (unsaved) return unsaved;
  try {
    const value = localStorage.getItem(key);
    return languages.find((language) => language === value) ?? "English";
  } catch {
    return "English";
  }
}
function subscribe(callback: () => void) {
  window.addEventListener(eventName, callback);
  window.addEventListener("storage", callback);
  return () => { window.removeEventListener(eventName, callback); window.removeEventListener("storage", callback); };
}
export function usePreferredLanguage(): Language {
  return useSyncExternalStore(subscribe, read, () => "English");
}
export function setPreferredLanguage(value: Language) {
  try {
    localStorage.setItem(key, value);
    unsaved = null;
  } catch {
    unsaved = value;
  }
  window.dispatchEvent(new Event(eventName));
}

const codes = { English: "en", Yoruba: "yo", Hausa: "ha", Igbo: "ig" };
export function useDocumentLanguage(language: Language) {
  useEffect(() => {
    document.documentElement.lang = codes[language];
    return () => { document.documentElement.lang = "en"; };
  }, [language]);
}
