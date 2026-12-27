import { writeFileSync } from "node:fs";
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

  it("has every panel text in both languages", () => {
    const [es, en] = [messagesFor("es"), messagesFor("en")];
    for (const group of ["panel", "errors"] as const) {
      expect(Object.keys(es[group])).toEqual(Object.keys(en[group]));
      for (const text of [...Object.values(es[group]), ...Object.values(en[group])]) {
        expect(text).not.toBe("");
      }
    }
    expect(JSON.stringify(es)).not.toMatch(/mascota/i);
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
