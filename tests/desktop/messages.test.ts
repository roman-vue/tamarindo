import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BackupError } from "../../src/db/backup.ts";
import { describeStartError, messagesFor } from "../../src/desktop/messages.ts";
import { loadToken } from "../../src/server/token.ts";
import { createTempFolder } from "../helpers/test-server.ts";

function catchError(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("It did not fail");
}

/** The path of each text, with its kind and its {gaps}: all that must be the same. */
function describeTexts(value: unknown, path = ""): Record<string, unknown> {
  if (typeof value === "object" && value !== null) {
    return Object.assign(
      {},
      ...Object.entries(value).map(([key, inner]) => describeTexts(inner, `${path}.${key}`)),
    );
  }
  if (typeof value === "function") return { [path]: `function of ${value.length}` };
  expect(String(value).trim(), path).not.toBe("");
  return { [path]: (String(value).match(/\{\w+\}/g) ?? []).sort() };
}

describe("messages", () => {
  it.each([
    ["es", "Salir"],
    ["es-CO", "Salir"],
    ["en-US", "Quit"],
    ["fr", "Quit"],
    ["", "Quit"],
  ])("chooses the language for %o", (locale, quit) => {
    expect(messagesFor(locale).quit).toBe(quit);
  });

  it("has the same texts in both languages", () => {
    const [es, en] = [describeTexts(messagesFor("es")), describeTexts(messagesFor("en"))];
    expect(Object.keys(es).length).toBeGreaterThan(200);
    expect(es).toEqual(en);
    expect(JSON.stringify(messagesFor("es"))).not.toMatch(/mascota/i);
  });

  it("has every text that the panel page asks for", () => {
    const html = readFileSync("src/desktop/page/panel.html", "utf8");
    const keys = [...html.matchAll(/data-(?:text|label|placeholder)="(\w+)"/g)].map(([, key]) => key!);
    expect(keys).toContain("githubInvite");
    for (const language of ["es", "en"]) {
      const { panel } = messagesFor(language);
      expect(keys.filter((key) => !Object.hasOwn(panel, key))).toEqual([]);
    }
  });

  it("explains a busy port", () => {
    const error = Object.assign(new Error("listen"), { code: "EADDRINUSE" });
    expect(describeStartError(error, 4780, messagesFor("es"))).toMatch(/puerto 4780 está ocupado/);
  });

  it("explains a damaged token without showing it", () => {
    const folder = createTempFolder();
    writeFileSync(join(folder, "token"), "broken-secret");
    const error = catchError(() => loadToken(folder));
    const text = describeStartError(error, 4780, messagesFor("en"));
    expect(text).toContain(join(folder, "token"));
    expect(text).not.toContain("broken-secret");
  });

  it.each(["es", "en"])("explains in %s that a failed copy changed nothing", (locale) => {
    const error = new BackupError("/data/tamarindo", new Error("disk full"));
    const text = describeStartError(error, 4780, messagesFor(locale));
    expect(text).toMatch(/No se cambió nada|Nothing was changed/);
    expect(text).toContain("/data/tamarindo");
  });

  it("shows the detail of any other error", () => {
    expect(describeStartError(new Error("disk full"), 4780, messagesFor("en"))).toContain(
      "disk full",
    );
  });
});
