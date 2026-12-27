import { languageOf } from "../core/language.ts";
import { readConfig } from "./config.ts";
import { createLogger } from "./logger.ts";
import { startServer } from "./server.ts";

const logger = createLogger();

try {
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const server = await startServer({
    ...readConfig({ env: process.env, dev: process.argv.includes("--dev") }),
    timeZone,
    language: languageOf(locale),
    logger,
  });
  // Not "once": npm and the watcher may repeat the signal, and a second one
  // without a handler would kill the process before it closes the database.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void server.close());
  }
} catch (error) {
  logger.error("server_start_failed", {
    message: error instanceof Error ? error.message : "Unknown error",
  });
  process.exitCode = 1;
}
