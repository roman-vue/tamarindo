import type { ScheduleDay } from "../../core/workday.ts";

export interface ScheduleFormOptions {
  container: HTMLElement;
  locale: string;
  labels: { dayStart: string; dayEnd: string };
}

export type ScheduleForm = ReturnType<typeof createScheduleForm>;

// Follows Date.getDay(), but the week starts on Monday.
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** One row per day. A day without a check does not count. */
export function createScheduleForm({ container, locale, labels }: ScheduleFormOptions) {
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const rows = WEEK.map((weekday) => {
    // 4 January 1970 was a Sunday.
    const name = dayName.format(new Date(Date.UTC(1970, 0, 4 + weekday)));
    const works = createInput("checkbox", name);
    const start = createInput("time", `${name}: ${labels.dayStart}`);
    const end = createInput("time", `${name}: ${labels.dayEnd}`);

    const check = document.createElement("label");
    check.className = "check";
    const text = document.createElement("span");
    text.textContent = name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
    check.append(works, text);
    const row = document.createElement("div");
    row.className = "day";
    row.append(check, start, end);

    works.addEventListener("change", () => {
      start.disabled = end.disabled = !works.checked;
      if (works.checked && start.value === "" && end.value === "") copyHours(start, end);
    });
    return { weekday, works, start, end, row };
  });
  container.replaceChildren(...rows.map(({ row }) => row));

  // Most people have the same hours every day.
  function copyHours(start: HTMLInputElement, end: HTMLInputElement): void {
    const source = rows.findLast(
      (row) => row.works.checked && row.start.value !== "" && row.end.value !== "",
    );
    if (!source) return;
    start.value = source.start.value;
    end.value = source.end.value;
  }

  return {
    write(schedule: ScheduleDay[]): void {
      for (const { weekday, works, start, end } of rows) {
        const day = schedule.find((candidate) => candidate.weekday === weekday);
        works.checked = day !== undefined;
        start.disabled = end.disabled = !works.checked;
        start.value = day?.startTime ?? "";
        end.value = day?.endTime ?? "";
      }
    },
    read(): ScheduleDay[] {
      return rows
        .filter(({ works }) => works.checked)
        .map(({ weekday, start, end }) => ({
          weekday,
          startTime: start.value,
          endTime: end.value,
        }));
    },
  };
}

function createInput(type: string, label: string): HTMLInputElement {
  const input = document.createElement("input");
  input.type = type;
  input.setAttribute("aria-label", label);
  return input;
}
