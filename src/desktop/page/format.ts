/** Minutes and seconds, like 24:05. */
export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

/** Whole minutes, like "1 h 30 min". */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** The number is never repeated: "3 h (2 h of updates)", or "2 h" and a note below. */
export function describeOvertime(
  { totalMs, updateMs }: { totalMs: number; updateMs: number },
  texts: { ofUpdates: string; allOfUpdates: string },
): { amount: string; note: string } {
  const total = formatDuration(totalMs);
  const updates = formatDuration(updateMs);
  if (updateMs < 60_000) return { amount: total, note: "" };
  if (updates === total) return { amount: total, note: texts.allOfUpdates };
  return { amount: `${total} (${updates} ${texts.ofUpdates})`, note: "" };
}

/** The local time as a datetime-local input wants it: YYYY-MM-DDTHH:MM. */
export function toLocalInput(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}
