import type { CurrentRoutine, Position } from "../../core/rounds.ts";
import type { RoutineInput } from "../../core/routines.ts";
import type { PanelTexts } from "../panel-contract.ts";

export interface StepView {
  /** Like "Focus, round 2 of 4 · Coding". */
  title: string;
  /** The task in a focus, and what comes next in a break. */
  detail: string;
  /** Only when the time is over. */
  notice: string;
  /** The button that starts the next step. Null while this one runs. */
  next: string | null;
  canFinish: boolean;
  canSkip: boolean;
  canCancel: boolean;
}

/** What the panel shows for one step of a routine. */
export function describeStep(
  routine: CurrentRoutine,
  remainingSeconds: number,
  texts: PanelTexts,
): StepView {
  const { step, round, rounds, waiting, next } = routine;
  const isFocus = step === "focus";
  const isOver = !waiting && remainingSeconds === 0;
  const name = { focus: texts.stepFocus, short_break: texts.stepShortBreak, long_break: texts.stepLongBreak };
  const nextRound = next?.step === "focus" ? fill(texts.comesNext, { round: next.round }) : "";

  let notice = "";
  if (isOver) notice = isFocus ? texts.focusOver : texts.breakOver;
  if (isOver && !next) notice = `${notice} ${texts.routineComplete}`;

  let button: string | null = null;
  if (waiting) button = startLabel(routine, texts);
  else if (isOver) button = next ? startLabel(next, texts) : texts.endRoutine;

  return {
    title: `${name[step]}, ${fill(texts.roundOf, { round, rounds })} · ${routine.name}`,
    detail: isFocus ? routine.task : nextRound,
    notice,
    next: button,
    canFinish: isFocus && !waiting && !isOver,
    // After the last step there is nothing left to skip or cancel.
    canSkip: isFocus ? isOver && next !== null && next.step !== "focus" : !isOver,
    canCancel: !(isOver && !next),
  };
}

/** Like "4 × 25 · breaks 5 and 15". */
export function describeRoutine(routine: RoutineInput, texts: PanelTexts): string {
  const { rounds, focusMinutes, shortBreakMinutes: short, longBreakMinutes: long } = routine;
  const breaks = short + long === 0 ? texts.noBreaks : fill(texts.breaksOf, { short, long });
  return `${rounds} × ${focusMinutes} · ${breaks}`;
}

function startLabel({ step, round }: Position, texts: PanelTexts): string {
  return step === "focus" ? fill(texts.startRound, { round }) : texts.startBreak;
}

function fill(text: string, values: Record<string, number>): string {
  return text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key]));
}
