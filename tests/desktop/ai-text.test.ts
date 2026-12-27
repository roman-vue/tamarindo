import { describe, expect, it } from "vitest";
import { messagesFor } from "../../src/desktop/messages.ts";
import { describeClient, describeLastUse, describeTest } from "../../src/desktop/page/ai-text.ts";

const { panel: texts } = messagesFor("es");

describe("AI texts", () => {
  it("says when an AI used Tamarindo", () => {
    const now = new Date("2026-12-21T15:00:00");
    // Local times: the panel shows the time of the computer.
    const last = (usedAt: string | null) => describeLastUse(usedAt, now, "es", texts);
    expect(last(null)).toBe("Último uso por una IA: nunca");
    expect(last("2026-12-21T10:42:00")).toBe("Último uso por una IA: hoy, 10:42");
    expect(last("2026-12-20T10:42:00")).toBe("Último uso por una IA: 20 dic 2026, 10:42");
  });

  it("only says that it works when the program connected", () => {
    const say = (tools: number | null, client: "connected" | "failed" | "missing" | "unchecked") =>
      describeTest({ tools, client }, "Codex", texts);
    expect(say(6, "connected")).toBe("Funciona: Codex se conectó. Tamarindo le ofrece 6 herramientas.");
    for (const client of ["failed", "missing", "unchecked"] as const) {
      expect(say(6, client)).not.toMatch(/Funciona/);
      expect(say(6, client)).toContain("Codex");
    }
    expect(say(null, "unchecked")).toBe(texts.aiTestNoAnswer);
  });

  it("does not call a missing program disconnected", () => {
    const client = { id: "codex", name: "Codex", connection: "none", canConnect: false } as const;
    expect(describeClient({ ...client, installed: false }, texts)).toBe("no encontrado");
    expect(describeClient({ ...client, installed: true }, texts)).toBe("sin conectar");
  });
});
