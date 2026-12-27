import type { ScheduleDay } from "../../core/workday.ts";

export interface WorkdaySettings {
  enabled: boolean;
  schedule: ScheduleDay[];
}

/** Whether there is something to save. The schedule only counts while tracking is on. */
export function isWorkdayChanged(saved: WorkdaySettings, edited: WorkdaySettings): boolean {
  if (saved.enabled !== edited.enabled) return true;
  return edited.enabled && describe(saved.schedule) !== describe(edited.schedule);
}

/** The days may come in another order. */
function describe(schedule: ScheduleDay[]): string {
  return schedule
    .map(({ weekday, startTime, endTime }) => `${weekday} ${startTime} ${endTime}`)
    .sort()
    .join();
}
