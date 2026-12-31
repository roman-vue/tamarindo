import express, { type Express, type RequestHandler } from "express";
import type { CompanionService } from "../core/companion.ts";
import type { HistoryService } from "../core/history.ts";
import type { LanguageService } from "../core/language.ts";
import type { NotesService } from "../core/notes.ts";
import type { PomodorosService } from "../core/pomodoros.ts";
import type { RetentionService } from "../core/retention.ts";
import type { RoutinesService } from "../core/routines.ts";
import type { SoundService } from "../core/sound.ts";
import type { StateService } from "../core/state.ts";
import type { SummaryService } from "../core/summary.ts";
import type { TasksService } from "../core/tasks.ts";
import type { WorkdayService } from "../core/workday.ts";
import { createErrorHandler, HttpError, routeNotFound } from "./errors.ts";
import type { Logger } from "./logger.ts";
import type { McpAccess } from "./mcp-access.ts";
import { createCompanionRoutes } from "./routes/companion.ts";
import { createHistoryRoutes } from "./routes/history.ts";
import { createLanguageRoutes } from "./routes/language.ts";
import { createMcpAccessRoutes } from "./routes/mcp-access.ts";
import { createNotesRoutes } from "./routes/notes.ts";
import { createOverviewRoutes } from "./routes/overview.ts";
import { createPomodorosRoutes } from "./routes/pomodoros.ts";
import { createRoutinesRoutes } from "./routes/routines.ts";
import { createSoundRoutes } from "./routes/sound.ts";
import { createTasksRoutes } from "./routes/tasks.ts";
import { createWorkdayRoutes } from "./routes/workday.ts";
import { checkHost, checkOrigin, requireToken } from "./security.ts";

const BODY_LIMIT_BYTES = 100 * 1024;

export interface AppOptions {
  notes: NotesService;
  tasks: TasksService;
  pomodoros: PomodorosService;
  routines: RoutinesService;
  workday: WorkdayService;
  state: StateService;
  summary: SummaryService;
  companion: CompanionService;
  language: LanguageService;
  sound: SoundService;
  history: HistoryService;
  retention: RetentionService;
  mcp: RequestHandler;
  token: string;
  mcpAccess: McpAccess;
  allowedOrigins: readonly string[];
  logger: Logger;
}

export function createApp(options: AppOptions): Express {
  const app = express();
  app.disable("x-powered-by");

  // The order matters: nothing reads the body before the token is checked.
  app.use(logRequests(options.logger));
  app.use(checkHost);
  app.use(checkOrigin(options.allowedOrigins));
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const readJson = [requireJson, express.json({ limit: BODY_LIMIT_BYTES })];
  // Before the API token: this route only accepts its own, and always answers.
  app.all("/mcp", requireToken(options.mcpAccess.token), readJson, options.mcp);

  app.use(requireToken(() => options.token));
  app.use(readJson);

  // Mounted without a prefix, so the log always has the full route pattern.
  app.use(createNotesRoutes(options.notes));
  app.use(createTasksRoutes(options.tasks));
  app.use(createPomodorosRoutes(options.pomodoros));
  app.use(createRoutinesRoutes(options.routines));
  app.use(createWorkdayRoutes(options.workday));
  app.use(createOverviewRoutes(options.state, options.summary));
  app.use(createCompanionRoutes(options.companion));
  app.use(createLanguageRoutes(options.language));
  app.use(createSoundRoutes(options.sound));
  app.use(createHistoryRoutes(options.history, options.workday, options.retention));
  app.use(createMcpAccessRoutes(options.mcpAccess));

  app.use(routeNotFound);
  app.use(createErrorHandler(options.logger));
  return app;
}

// Express skips other body types, and then the optional fields would be ignored.
const requireJson: RequestHandler = (req, _res, next) => {
  const hasBody =
    req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"]) > 0;
  if (hasBody && !req.is("application/json")) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "The body must be application/json");
  }
  next();
};

function logRequests(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = performance.now();
    res.once("close", () => {
      // The pattern, not the URL: a search has the text of notes in it.
      const route = (req.route as { path: string } | undefined)?.path ?? null;
      logger.info("request", {
        method: req.method,
        route,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      });
    });
    next();
  };
}
