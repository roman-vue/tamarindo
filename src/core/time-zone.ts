import { ValidationError } from "./errors.ts";

// Local dates are YYYY-MM-DD strings and local times are HH:MM strings.
// Instants are milliseconds since the Unix epoch.
const DAY_MS = 24 * 60 * 60_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

export function validateTimeZone(timeZone: string): string {
  try {
    formatterFor(timeZone);
  } catch {
    throw new ValidationError(`Unknown time zone: ${timeZone}`);
  }
  return timeZone;
}

/** Accepts only real dates, from year 1000 to 2999. */
export function isLocalDate(text: string): boolean {
  if (!/^[12]\d{3}-\d{2}-\d{2}$/.test(text)) return false;
  const instant = Date.parse(`${text}T00:00:00Z`);
  // Some impossible dates, like February 30, may roll over to the next month.
  return !Number.isNaN(instant) && new Date(instant).toISOString().startsWith(text);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Follows Date.getDay(): 0 is Sunday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The Monday of the week of a local date. */
export function startOfWeek(date: string): string {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

export function localDateOf(instant: number, timeZone: string): string {
  return new Date(instant + offsetAt(instant, timeZone)).toISOString().slice(0, 10);
}

/** The local time as HH:MM. */
export function localTimeOf(instant: number, timeZone: string): string {
  return new Date(instant + offsetAt(instant, timeZone)).toISOString().slice(11, 16);
}

/** The difference with UTC at that moment, like "UTC-05:00". */
export function offsetOf(instant: number, timeZone: string): string {
  const minutes = Math.round(offsetAt(instant, timeZone) / 60_000);
  const size = new Date(Math.abs(minutes) * 60_000).toISOString().slice(11, 16);
  return `UTC${minutes < 0 ? "-" : "+"}${size}`;
}

export function startOfDay(date: string, timeZone: string): number {
  return toInstant(date, "00:00", timeZone);
}

/** From the start of the first date to the end of the last one, as UTC dates. */
export function utcRange(from: string, to: string, timeZone: string) {
  return {
    start: new Date(startOfDay(from, timeZone)).toISOString(),
    end: new Date(startOfDay(addDays(to, 1), timeZone)).toISOString(),
  };
}

/**
 * When the clocks change, a local time may happen twice or never. Uses the
 * first one if it is repeated, and moves it forward if it is skipped.
 */
export function toInstant(date: string, time: string, timeZone: string): number {
  const wallTime = Date.parse(`${date}T${time}:00Z`);
  const offsetBefore = offsetAt(wallTime - DAY_MS, timeZone);
  const offsetAfter = offsetAt(wallTime + DAY_MS, timeZone);

  const withBefore = wallTime - offsetBefore;
  const withAfter = wallTime - offsetAfter;
  if (offsetAt(withBefore, timeZone) === offsetBefore) return withBefore;
  if (offsetAt(withAfter, timeZone) === offsetAfter) return withAfter;
  return withBefore;
}

// Milliseconds to add to UTC to get the local time.
function offsetAt(instant: number, timeZone: string): number {
  const parts = new Map(
    formatterFor(timeZone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, Number(value)]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? 0;
  const localAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return localAsUtc - Math.floor(instant / 1000) * 1000;
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}
