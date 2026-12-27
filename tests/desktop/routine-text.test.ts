import { describe, expect, it } from "vitest";
import type { CurrentRoutine } from "../../src/core/rounds.ts";
import { messagesFor } from "../../src/desktop/messages.ts";
import { describeRoutine, describeStep } from "../../src/desktop/page/routine-text.ts";
import { createRoutine } from "../helpers/state.ts";

const texts = messagesFor("es").panel;
const FOCUS: Partial<CurrentRoutine> = {
  round: 2,
  step: "focus",
  task: "Escribir tests",
  next: { round: 2, step: "short_break" },
};
const LONG: Partial<CurrentRoutine> = { round: 4, step: "long_break", next: null };

/** The visible buttons, in the order of the panel. */
function show(changes: Partial<CurrentRoutine>, remainingSeconds: number) {
  const { title, detail, notice, ...step } = describeStep(
    createRoutine(changes),
    remainingSeconds,
    texts,
  );
  const buttons = [
    step.next,
    step.canSkip && texts.skipBreak,
    step.canFinish && texts.finish,
    step.canCancel && texts.cancel,
  ].filter(Boolean);
  return { title, detail, notice, buttons };
}

describe("a step of a routine", () => {
  it("shows the focus with its round and its task", () => {
    expect(show(FOCUS, 60)).toEqual({
      title: "Foco, ronda 2 de 4 · Programar",
      detail: "Escribir tests",
      notice: "",
      buttons: ["Terminar", "Cancelar"],
    });
  });

  it("offers the break with one click when the focus ends", () => {
    expect(show(FOCUS, 0)).toMatchObject({
      notice: "Se acabó el tiempo.",
      buttons: ["Empezar descanso", "Saltar descanso", "Cancelar"],
    });
  });

  it("offers the next round when there is no break", () => {
    const next = { round: 3, step: "focus" } as const;
    expect(show({ ...FOCUS, next }, 0).buttons).toEqual(["Empezar ronda 3", "Cancelar"]);
  });

  it("shows the break and what comes next", () => {
    expect(show({}, 60)).toEqual({
      title: "Descanso corto, ronda 1 de 4 · Programar",
      detail: "Sigue: ronda 2",
      notice: "",
      buttons: ["Saltar descanso", "Cancelar"],
    });
    expect(show({}, 0)).toMatchObject({
      notice: "Se acabó el descanso.",
      buttons: ["Empezar ronda 2", "Cancelar"],
    });
  });

  it.each([
    ["a break", {}, ["Empezar descanso", "Saltar descanso", "Cancelar"]],
    ["a focus", FOCUS, ["Empezar ronda 2", "Cancelar"]],
  ])("starts %s that waits", (_step, changes, buttons) => {
    expect(show({ ...changes, waiting: true }, 300)).toMatchObject({ notice: "", buttons });
  });

  it.each([
    ["the long break", LONG, "Se acabó el descanso. Rutina completa."],
    ["the last focus without a break", { ...FOCUS, next: null }, "Se acabó el tiempo. Rutina completa."],
  ])("says that the routine is complete after %s", (_step, changes, notice) => {
    expect(show(changes, 0)).toMatchObject({ notice, buttons: ["Listo"] });
  });
});

it("describes a routine in one line", () => {
  const routine = { name: "A", focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, rounds: 4 };
  expect(describeRoutine(routine, texts)).toBe("4 × 25 · descansos 5 y 15");
  const none = { ...routine, shortBreakMinutes: 0, longBreakMinutes: 0, rounds: 1 };
  expect(describeRoutine(none, texts)).toBe("1 × 25 · sin descanso");
});
