import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_LANGUAGE, findLanguage, type Language } from "../core/language.ts";

/** Keeps the country of the system when it speaks the same language: it changes the dates. */
export function chooseLocale(language: Language, systemLocale: string): string {
  const system = /^es\b/i.test(systemLocale) ? "es" : "en";
  const wanted = language === "automatic" ? system : language;
  return new RegExp(`^${wanted}\\b`, "i").test(systemLocale) ? systemLocale : wanted;
}

const FILE = "language";

/**
 * A copy of the setting, only for the message of a failed start: then there is no
 * server to ask. The database always wins.
 */
export function keepLanguageCopy(folder: string, language: Language): void {
  writeFileSync(join(folder, FILE), language);
}

export function readLanguageCopy(folder: string): Language {
  try {
    return findLanguage(readFileSync(join(folder, FILE), "utf8")) ?? DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}
