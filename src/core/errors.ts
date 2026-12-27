export class ValidationError extends Error {
  override name = "ValidationError";
}

export class NotFoundError extends Error {
  override name = "NotFoundError";
}

export class ConflictError extends Error {
  override name = "ConflictError";
}

export class DisabledError extends Error {
  override name = "DisabledError";
}

/** The time of a session is already part of another one. */
export class OverlapError extends Error {
  override name = "OverlapError";
  readonly startedAt: string;
  /** Null when the other session is still active. */
  readonly endedAt: string | null;

  constructor(startedAt: string, endedAt: string | null) {
    super("The session overlaps another one");
    this.startedAt = startedAt;
    this.endedAt = endedAt;
  }
}

/** The date is older than the history that the user keeps. */
export class ExpiredError extends Error {
  override name = "ExpiredError";
}
