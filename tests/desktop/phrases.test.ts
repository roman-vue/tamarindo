import { describe, expect, it } from "vitest";
import type { Mood } from "../../src/core/mood.ts";
import { messagesFor } from "../../src/desktop/messages.ts";
import { choosePhrase } from "../../src/desktop/phrases.ts";
import { createPomodoro, createRoutine, createState } from "../helpers/state.ts";

// 18:42 in Bogota.
const NOW = new Date("2026-12-21T23:42:00.000Z");
const mood = (name: Mood) => createState({ mood: name });
const started = (plannedMinutes: number) =>
  createState({ pomodoro: createPomodoro({ plannedMinutes }) });

describe.each([
  [
    "es",
    {
      started: "Listo. Solo esto por 25 minutos.",
      one: "Listo. Solo esto por 1 minuto.",
      finished: "Una menos. Estira un rato.",
      break: "Descansa 5 minutos. Yo te aviso.",
      complete: "Rutina completa. Eso era todo.",
      tired: /^Ya son las 18:42\. ¿Cerramos\?$/,
      sad: "¿En qué andas? Empecemos con algo pequeño.",
    },
  ],
  [
    "en",
    {
      started: "Okay. Just this for 25 minutes.",
      one: "Okay. Just this for 1 minute.",
      finished: "One down. Go stretch.",
      break: "Rest for 5 minutes. I'll let you know.",
      complete: "Routine complete. That was all.",
      tired: /^It's 6:42\sPM already\. Wrap up\?$/,
      sad: "What are you on? Let's start small.",
    },
  ],
] as const)("in %s", (locale, expected) => {
  const { phrases } = messagesFor(locale);
  const calm = mood("calm");

  it("speaks when a pomodoro starts or finishes", () => {
    expect(choosePhrase(phrases, calm, started(25), "pomodoro_started", NOW)).toBe(
      expected.started,
    );
    expect(choosePhrase(phrases, calm, started(1), "pomodoro_started", NOW)).toBe(expected.one);
    expect(choosePhrase(phrases, started(25), mood("happy"), "pomodoro_finished", NOW)).toBe(
      expected.finished,
    );
  });

  it("speaks when a break starts and when a routine is complete", () => {
    const onBreak = createState({ routine: createRoutine() });
    expect(choosePhrase(phrases, calm, onBreak, "break_started", NOW)).toBe(expected.break);
    expect(choosePhrase(phrases, onBreak, calm, "routine_finished", NOW)).toBe(expected.complete);
  });

  it.skipIf(process.env["TZ"] === "UTC")("says the local time outside the schedule", () => {
    expect(choosePhrase(phrases, calm, mood("tired"), undefined, NOW)).toMatch(expected.tired);
  });

  it("speaks after a long time without focus", () => {
    expect(choosePhrase(phrases, calm, mood("sad"), undefined, NOW)).toBe(expected.sad);
  });
});

describe("silence", () => {
  const { phrases } = messagesFor("en");

  it.each(["calm", "happy", "tired", "sad"] as const)("while the mood stays %s", (name) => {
    expect(choosePhrase(phrases, mood(name), mood(name), undefined, NOW)).toBeNull();
  });

  it("when the app has just started", () => {
    expect(choosePhrase(phrases, undefined, mood("tired"), undefined, NOW)).toBeNull();
  });

  it.each(["notes", "pomodoro_cancelled", "workday", "routines"] as const)("after %s", (change) => {
    expect(choosePhrase(phrases, mood("calm"), mood("calm"), change, NOW)).toBeNull();
  });
});
