/** Apart from the server, because the bridge says the same while Tamarindo is closed. */
export const SERVER_INFO = { name: "tamarindo", version: "1.0.0" };

export function describeServer(timeZone: string): string {
  return (
    "Tamarindo keeps the user's notes, pomodoros and work time. " +
    `Timestamps are in UTC and days are local dates in ${timeZone}. ` +
    "Fields ending in Ms are milliseconds. " +
    "A task is what the user does, and a note is something to remember. " +
    "Work, pomodoros and done tasks before historyDeletedBefore were deleted: they are unknown, not zero."
  );
}
