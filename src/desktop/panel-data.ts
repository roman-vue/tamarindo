import { localDateOf, startOfWeek, toInstant, weekdayOf } from "../core/time-zone.ts";
import type { ScheduleDay, WorkSession } from "../core/workday.ts";
import type { ApiClient } from "./api-client.ts";
import type { PanelData, PanelView } from "./panel-contract.ts";

export interface PanelContext {
  timeZone: string;
  now: Date;
  /** The session that was already open when the app started, if nobody answered yet. */
  unansweredSessionId: number | null;
}

export async function loadPanelData(
  api: ApiClient,
  { timeZone, now, unansweredSessionId }: PanelContext,
): Promise<Omit<PanelData, "locale" | "texts" | "draft" | "editDraft" | "dataFolder" | "version">> {
  const [state, settings, schedule, routines, retention, access, lastRoutine, language, sound] = await Promise.all([
    api.state(),
    api.settings(),
    api.schedule(),
    api.routines(),
    api.retention(),
    api.mcpAccess(),
    api.lastRoutine(),
    api.language(),
    api.sound(),
  ]);
  const { enabled, session } = state.workday;

  let view: PanelView = "main";
  if (!settings.workday.answered) view = "welcome";
  else if (session && session.id === unansweredSessionId) view = "finish";
  else if (retention.ask) view = "retention";
  else if (access.invite) view = "invite";

  return {
    view,
    language,
    sound,
    pomodoro: state.pomodoro,
    routine: state.routine,
    routines,
    // The last one may be gone, or have another name now.
    mainRoutine: routines.find(({ name }) => name === lastRoutine) ?? routines[0] ?? null,
    retention,
    aiLastUsedAt: access.lastUsedAt,
    workday: {
      enabled,
      session,
      weekOvertime: enabled ? await readWeekOvertime(api, timeZone, now) : null,
      schedule,
    },
    suggestedEnd: view === "finish" ? suggestEnd(session!, schedule, timeZone, now) : null,
  };
}

async function readWeekOvertime(api: ApiClient, timeZone: string, now: Date) {
  const today = localDateOf(now.getTime(), timeZone);
  const { total } = await api.overtime({ from: startOfWeek(today), to: today });
  return { totalMs: total.normalMs + total.updateMs, updateMs: total.updateMs };
}

/** The end of the schedule on the day it started, if that makes sense. */
export function suggestEnd(
  session: WorkSession,
  schedule: ScheduleDay[],
  timeZone: string,
  now: Date,
): string | null {
  const start = Date.parse(session.startedAt);
  const date = localDateOf(start, timeZone);
  const day = schedule.find(({ weekday }) => weekday === weekdayOf(date));
  if (!day) return null;
  const end = toInstant(date, day.endTime, timeZone);
  return end > start && end <= now.getTime() ? new Date(end).toISOString() : null;
}
