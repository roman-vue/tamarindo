import { once } from "node:events";
import { chmodSync, closeSync, mkdirSync, openSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { OnChange } from "../core/changes.ts";
import type { Clock } from "../core/clock.ts";
import { createCompanionService } from "../core/companion.ts";
import { createHistoryService } from "../core/history.ts";
import { createLanguageService } from "../core/language.ts";
import { createNotesService } from "../core/notes.ts";
import { createPomodorosService } from "../core/pomodoros.ts";
import { createRetentionService } from "../core/retention.ts";
import { createRoutinesService } from "../core/routines.ts";
import { createSoundService } from "../core/sound.ts";
import { createStateService } from "../core/state.ts";
import { createSummaryService } from "../core/summary.ts";
import { createTasksService } from "../core/tasks.ts";
import { createWorkdayService } from "../core/workday.ts";
import { createAiUseRepository } from "../db/ai-use-repository.ts";
import { createCompanionRepository } from "../db/companion-repository.ts";
import { openDatabase } from "../db/database.ts";
import { createLanguageRepository } from "../db/language-repository.ts";
import { createNotesRepository } from "../db/notes-repository.ts";
import { createPomodorosRepository } from "../db/pomodoros-repository.ts";
import { createRetentionRepository } from "../db/retention-repository.ts";
import { createRoutinesRepository } from "../db/routines-repository.ts";
import { createSoundRepository } from "../db/sound-repository.ts";
import { createTasksRepository } from "../db/tasks-repository.ts";
import { createWorkdayRepository } from "../db/workday-repository.ts";
import { createApp } from "./app.ts";
import type { Config } from "./config.ts";
import { describeError } from "./errors.ts";
import type { Logger } from "./logger.ts";
import { createMcpAccess } from "./mcp-access.ts";
import { createMcpRoute } from "./mcp.ts";
import { loadToken } from "./token.ts";

const HOST = "127.0.0.1";
const DEFAULT_GRACE_MS = 5_000;
const RETENTION_CHECK_MS = 60 * 60_000;

export interface ServerOptions extends Config {
  timeZone: string;
  /** For the example routines of a new database. Default: Spanish. */
  language?: "es" | "en";
  logger: Logger;
  clock?: Clock;
  /** Tells the process that runs the server about every saved change. */
  onChange?: OnChange;
  /** Tells it that an AI used a tool, at most once a minute. */
  onAiUse?: () => void;
  /** How long to wait for active requests when closing. */
  graceMs?: number;
  /** How often to look for old history. The app may stay open for weeks. */
  retentionCheckMs?: number;
}

export interface RunningServer {
  port: number;
  /** Safe to call more than once. */
  close(): Promise<void>;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { dataDir, logger, timeZone, clock, onChange } = options;
  const { graceMs = DEFAULT_GRACE_MS, retentionCheckMs = RETENTION_CHECK_MS } = options;
  const server = createServer();

  // Takes the port first: if another copy is running, this one must not touch
  // its database.
  server.listen(options.port, HOST);
  await once(server, "listening");

  let db: DatabaseSync | undefined;
  let closing: Promise<void> | undefined;
  let retentionTimer: ReturnType<typeof setInterval> | undefined;
  try {
    // No await from here on, so no request can arrive before the app is ready.
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const token = loadToken(dataDir);
    db = openPrivateDatabase(join(dataDir, "tamarindo.db"), clock, options.language);
    const mcpAccess = createMcpAccess({
      dataDir,
      repository: createAiUseRepository(db),
      clock,
      onUse: options.onAiUse,
    });
    const notes = createNotesService(createNotesRepository(db), clock, onChange);
    const routines = createRoutinesService(createRoutinesRepository(db), onChange);
    const tasks = createTasksService(createTasksRepository(db), clock, onChange);
    const pomodoros = createPomodorosService(
      createPomodorosRepository(db),
      clock,
      onChange,
      routines.findByName,
      tasks.addOnce,
    );
    const retention = createRetentionService(
      createRetentionRepository(db),
      timeZone,
      clock,
      onChange,
    );
    const workday = createWorkdayService(
      createWorkdayRepository(db),
      timeZone,
      clock,
      onChange,
      retention.deletesBefore,
    );
    const state = createStateService(pomodoros, workday, clock);
    const summary = createSummaryService(notes, pomodoros, workday, tasks, timeZone, clock);
    const companion = createCompanionService(createCompanionRepository(db), onChange);
    const language = createLanguageService(createLanguageRepository(db), onChange);
    const sound = createSoundService(createSoundRepository(db), onChange);
    const history = createHistoryService(pomodoros, workday, tasks, timeZone, clock);
    const services = { notes, pomodoros, workday, state, summary, retention };
    const app = createApp({
      ...services,
      tasks,
      companion,
      language,
      sound,
      routines,
      history,
      mcp: createMcpRoute({ ...services, access: mcpAccess, timeZone, logger }),
      token,
      mcpAccess,
      allowedOrigins: options.allowedOrigins,
      logger,
    });
    const deleteOldHistory = () => {
      try {
        retention.deleteOld();
      } catch (error) {
        // Old history is no reason to stop the app. It tries again later.
        logger.error("retention_failed", describeError(error));
      }
    };
    deleteOldHistory();
    retentionTimer = setInterval(deleteOldHistory, retentionCheckMs);
    server.on("request", (req, res) => {
      // A kept-alive connection would delay the shutdown after its last response.
      res.once("close", () => {
        if (closing) setImmediate(() => server.closeIdleConnections());
      });
      app(req, res);
    });
  } catch (error) {
    server.close();
    db?.close();
    throw error;
  }

  const openDb = db;
  async function shutdown(): Promise<void> {
    clearInterval(retentionTimer);
    const closed = once(server, "close");
    server.close();
    const timer = setTimeout(() => server.closeAllConnections(), graceMs);
    await closed;
    clearTimeout(timer);
    openDb.close();
    logger.info("server_stopped");
  }

  const { port } = server.address() as AddressInfo;
  logger.info("server_started", { host: HOST, port, dataDir });
  return { port, close: () => (closing ??= shutdown()) };
}

// SQLite would create the file with the default permissions.
function openPrivateDatabase(path: string, clock?: Clock, language?: "es" | "en"): DatabaseSync {
  closeSync(openSync(path, "a", 0o600));
  // That mode is only for a new file: one that others could read stays open.
  chmodSync(path, 0o600);
  return openDatabase(path, clock, language);
}
