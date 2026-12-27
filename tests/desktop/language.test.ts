import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../src/core/language.ts";
import { chooseLocale, keepLanguageCopy, readLanguageCopy } from "../../src/desktop/language.ts";
import { createTempFolder } from "../helpers/test-server.ts";

it.each([
  ["automatic", "es-CO", "es-CO"],
  ["automatic", "es", "es"],
  ["automatic", "en-GB", "en-GB"],
  // Neither the texts nor the dates are in French.
  ["automatic", "fr-FR", "en"],
  ["automatic", "est", "en"],
  ["automatic", "", "en"],
  ["es", "en-US", "es"],
  ["es", "es-MX", "es-MX"],
  ["en", "es-CO", "en"],
  ["en", "en-GB", "en-GB"],
] as const)("%s in a system in %o is %s", (language, system, locale) => {
  expect(chooseLocale(language, system)).toBe(locale);
});

it("remembers the language for when the server cannot start", () => {
  const folder = createTempFolder();
  expect(readLanguageCopy(folder)).toBe("automatic");
  for (const language of LANGUAGES) {
    keepLanguageCopy(folder, language);
    expect(readLanguageCopy(folder)).toBe(language);
  }
  writeFileSync(join(folder, "language"), "broken");
  expect(readLanguageCopy(folder)).toBe("automatic");
});
