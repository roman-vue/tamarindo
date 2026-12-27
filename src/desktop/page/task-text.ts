import type { Task, TaskPlace } from "../../core/tasks.ts";
import type { PanelTexts } from "../panel-contract.ts";

type Texts = Pick<
  PanelTexts,
  "freePomodoro" | "workdayTitle" | "updateSession" | "taskCreated" | "taskDone"
>;

/** The page only takes types from the core. */
const FREE_POMODORO = "free";

export function describeRoutineName(
  routine: string | null,
  texts: Pick<PanelTexts, "freePomodoro" | "pomodoroTitle">,
): string {
  if (routine === null) return texts.pomodoroTitle;
  return routine === FREE_POMODORO ? texts.freePomodoro : routine;
}

/** Like "Done Dec 22, 2026 · Coding · Workday" and, below, where it was created. */
export function describeTask(task: Task, locale: string, texts: Texts): string[] {
  const line = (label: string, date: string, place: TaskPlace) => {
    const day = new Date(date).toLocaleDateString(locale, { dateStyle: "medium" });
    return [`${label} ${day}`, ...describePlace(place, texts)].join(" · ");
  };
  const created = line(texts.taskCreated, task.createdAt, task.createdIn);
  return task.doneAt === null ? [created] : [line(texts.taskDone, task.doneAt, task.doneIn!), created];
}

function describePlace({ routine, workday }: TaskPlace, texts: Texts): string[] {
  return [
    ...(routine === null ? [] : [routine === FREE_POMODORO ? texts.freePomodoro : routine]),
    ...(workday ? [workday.kind === "update" ? texts.updateSession : texts.workdayTitle] : []),
  ];
}
