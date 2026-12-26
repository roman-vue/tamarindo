import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { ConflictError, DisabledError, NotFoundError, ValidationError } from "../core/errors.ts";
import type { Logger } from "./logger.ts";

interface FieldError {
  field: string;
  message: string;
}

export class HttpError extends Error {
  override name = "HttpError";
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[] | undefined;

  constructor(status: number, code: string, message: string, errors?: FieldError[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

export const routeNotFound: RequestHandler = () => {
  throw new HttpError(404, "NOT_FOUND", "Route not found");
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // Express recognizes error handlers by their four parameters.
  return (error: unknown, _req, res, _next) => {
    const known = toHttpError(error);
    if (!known) logger.error("unexpected_error", describeError(error));
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const { status, code, message, errors } =
      known ?? new HttpError(500, "INTERNAL", "Internal error");
    res.status(status).json({ success: false, code, message, ...(errors && { errors }) });
  };
}

/** Returns null for an unexpected error: its message may quote user data. */
export function toHttpError(error: unknown): HttpError | null {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) {
    const errors = error.issues.map(({ path, message }) => ({ field: path.join("."), message }));
    return new HttpError(400, "VALIDATION_ERROR", "Invalid request data", errors);
  }
  if (error instanceof ValidationError) {
    return new HttpError(400, "VALIDATION_ERROR", error.message);
  }
  if (error instanceof NotFoundError) return new HttpError(404, "NOT_FOUND", error.message);
  if (error instanceof ConflictError) return new HttpError(409, "CONFLICT", error.message);
  if (error instanceof DisabledError) return new HttpError(409, "WORKDAY_DISABLED", error.message);
  return fromExpress(error);
}

// Express reports a bad body or URL as an error with a 4xx status. Its message
// may quote the body, so it is replaced.
function fromExpress(error: unknown): HttpError | null {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== "number" || status < 400 || status > 499) return null;
  if (status === 413) return new HttpError(413, "BODY_TOO_LARGE", "The request body is too large");
  if (status === 415) {
    return new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "The body encoding is not supported");
  }
  return new HttpError(400, "INVALID_REQUEST", "The request is malformed or its JSON is invalid");
}

// Leaves the message out: it may quote user data.
export function describeError(error: unknown) {
  if (!(error instanceof Error)) return { name: typeof error };
  const frames = (error.stack ?? "")
    .replace(error.message, "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .map((line) => line.trim());
  return { name: error.name, code: String((error as { code?: unknown }).code ?? ""), frames };
}
