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
    expect(say(6, "connected")).toMatchObject({
      title: "Funciona",
      text: "Codex se conectó. Tamarindo le ofrece 6 herramientas.",
    });
    for (const client of ["failed", "missing", "unchecked"] as const) {
      const { title, text } = say(6, client);
      expect(title).not.toMatch(/Funciona/);
      expect(text).toContain("Codex");
    }
    expect(say(null, "connected").title).toBe(texts.aiNoAnswer);
  });

  it("says what to do next, and only suggests a request that can work", () => {
    for (const language of ["es", "en"]) {
      const { panel } = messagesFor(language);
      const results = (["connected", "unchecked", "failed", "missing"] as const).map((client) =>
        describeTest({ tools: 6, client }, "Codex", panel),
      );
      const noAnswer = describeTest({ tools: null, client: "unchecked" }, "Codex", panel);
      expect(results.map(({ tryIt }) => tryIt !== null)).toEqual([true, true, false, false]);
      expect(noAnswer.tryIt).toBeNull();
      // Nothing is left to fill in, and each case has its own explanation.
      const texts = [...results, noAnswer].map(({ title, text }) => `${title} ${text}`);
      expect(JSON.stringify([results, noAnswer])).not.toMatch(/[{]\w+[}]/);
      expect(new Set(texts).size).toBe(5);
    }
  });

  it("does not call a missing program disconnected", () => {
    const client = { id: "codex", name: "Codex", connection: "none", canConnect: false } as const;
    expect(describeClient({ ...client, installed: false }, texts)).toBe("no encontrado");
    expect(describeClient({ ...client, installed: true }, texts)).toBe("sin conectar");
  });
});
