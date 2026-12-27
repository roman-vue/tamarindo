import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { HttpError } from "./errors.ts";

// Stops DNS rebinding: a web page can point its own domain to 127.0.0.1, but
// the browser still sends that domain as Host.
export const checkHost: RequestHandler = (req, _res, next) => {
  const port = req.socket.localPort;
  const host = req.headers.host?.toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    throw new HttpError(403, "HOST_NOT_ALLOWED", "Host not allowed");
  }
  next();
};

// Only browsers send Origin, so a request without it is accepted.
export function checkOrigin(allowedOrigins: readonly string[]): RequestHandler {
  return (req, _res, next) => {
    const { origin } = req.headers;
    if (origin !== undefined && !allowedOrigins.includes(origin)) {
      throw new HttpError(403, "ORIGIN_NOT_ALLOWED", "Origin not allowed");
    }
    next();
  };
}

/** A function, because the token of the MCP can change while the app is open. */
export function requireToken(token: () => string): RequestHandler {
  return (req, res, next) => {
    const given = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (!timingSafeEqual(digest(given), digest(token()))) {
      res.set("WWW-Authenticate", "Bearer");
      throw new HttpError(401, "UNAUTHORIZED", "Missing or invalid token");
    }
    next();
  };
}

// timingSafeEqual throws if the lengths differ. Hashes always have the same one.
function digest(text: string): Buffer {
  return createHash("sha256").update(text).digest();
}
