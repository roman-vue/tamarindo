import { ignoreChanges, type OnChange } from "./changes.ts";
import { ValidationError } from "./errors.ts";

/** "automatic" follows the system. */
export const LANGUAGES = ["automatic", "es", "en"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "automatic";

/** What the app speaks in a system with this locale: English, unless it is Spanish. */
export function languageOf(locale: string): "es" | "en" {
  return /^es\b/i.test(locale) ? "es" : "en";
}

export interface LanguageRepository {
  read(): string | null;
  save(language: Language): void;
}

export type LanguageService = ReturnType<typeof createLanguageService>;

export function createLanguageService(
  repository: LanguageRepository,
  onChange: OnChange = ignoreChanges,
) {
  return {
    current: () => findLanguage(repository.read()) ?? DEFAULT_LANGUAGE,

    choose(wanted: string): Language {
      const language = findLanguage(wanted);
      if (!language) throw new ValidationError(`The language must be one of ${LANGUAGES.join(", ")}`);
      repository.save(language);
      onChange("language");
      return language;
    },
  };
}

export function findLanguage(text: string | null): Language | undefined {
  return LANGUAGES.find((language) => language === text);
}
