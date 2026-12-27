import { toNodeHandler } from "@modelcontextprotocol/node";
import { type CallToolResult, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { RequestHandler } from "express";
import type { Note, NotesService } from "../core/notes.ts";
import type { PomodorosService } from "../core/pomodoros.ts";
import type { RetentionService } from "../core/retention.ts";
import type { StateService } from "../core/state.ts";
import type { SummaryService } from "../core/summary.ts";
import type { WorkdayService } from "../core/workday.ts";
import { describeError, toHttpError } from "./errors.ts";
import type { Logger } from "./logger.ts";
import type { McpAccess } from "./mcp-access.ts";
import {
  createNoteBody,
  noInput,
  overtimeQuery,
  searchNotesInput,
  startPomodoroBody,
  summaryQuery,
} from "./validation.ts";

const SERVER_INFO = { name: "tamarindo", version: "1.0.0" };
// Keeps the answers short for the AI. The HTTP API has no limit.
const MAX_NOTES = 20;
const MAX_TASKS = 20;

const READS = { readOnlyHint: true, openWorldHint: false };
const WRITES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export interface McpOptions {
  notes: NotesService;
  pomodoros: PomodorosService;
  workday: WorkdayService;
  state: StateService;
  summary: SummaryService;
  retention: RetentionService;
  access: Pick<McpAccess, "recordUse">;
  timeZone: string;
  logger: Logger;
}

/** The caller must check Host, Origin and the token first: the SDK does not. */
export function createMcpRoute(options: McpOptions): RequestHandler {
  const onerror = (error: Error) => options.logger.error("mcp_error", describeError(error));
  // Builds a server for each request, so the tools always follow the settings.
  const handler = createMcpHandler(() => createToolServer(options), { onerror });
  const handleNode = toNodeHandler(handler, { onerror });
  return (req, res) => handleNode(req, res, req.body);
}

function createToolServer(options: McpOptions): McpServer {
  const { notes, pomodoros, workday, state, summary, retention, access, timeZone, logger } =
    options;
  const server = new McpServer(SERVER_INFO, {
    // Without change notices, no client keeps a stream open and delays the shutdown.
    capabilities: { tools: { listChanged: false } },
    instructions:
      "Tamarindo keeps the user's notes, pomodoros and work time. " +
      `Timestamps are in UTC and days are local dates in ${timeZone}. ` +
      "Fields ending in Ms are milliseconds. " +
      "A task is what the user does, and a note is something to remember. " +
      "Work, pomodoros and done tasks before historyDeletedBefore were deleted: they are unknown, not zero.",
  });

  // Without it, the AI would say "no overtime" about a week that is gone.
  function markDeleted(from: string) {
    const { deletedBefore } = retention.status();
    return deletedBefore !== null && from < deletedBefore
      ? { historyDeletedBefore: deletedBefore }
      : {};
  }

  // The SDK sends the message of any exception to the client, and an
  // unexpected one may quote private data.
  function answer(action: () => object): CallToolResult {
    try {
      // Here and not in the route: listing the tools is not using them.
      access.recordUse();
      return { content: [{ type: "text", text: JSON.stringify(action()) }] };
    } catch (error) {
      const known = toHttpError(error);
      if (!known) logger.error("unexpected_error", describeError(error));
      const text = known?.message ?? "Internal error";
      return { content: [{ type: "text", text }], isError: true };
    }
  }

  server.registerTool(
    "create_note",
    {
      description: "Save a new note, with optional tags.",
      inputSchema: createNoteBody,
      annotations: WRITES,
    },
    (input) => answer(() => notes.create(input)),
  );

  server.registerTool(
    "search_notes",
    {
      description:
        `Find notes by their text. Returns up to ${MAX_NOTES}, newest first, ` +
        "and totalNotes with the number of matches.",
      inputSchema: searchNotesInput,
      annotations: READS,
    },
    ({ query }) => answer(() => limitNotes(notes.search(query))),
  );

  server.registerTool(
    "start_pomodoro",
    {
      description:
        "Start a pomodoro, or the first round of a saved routine. The task is optional. " +
        "Fails if another one, or a routine, is active.",
      inputSchema: startPomodoroBody,
      annotations: WRITES,
    },
    (input) => answer(() => pomodoros.start(input)),
  );

  server.registerTool(
    "finish_pomodoro",
    {
      description:
        "Finish the active pomodoro. Fails if there is none. " +
        "In a routine it finishes only the current focus: the user starts the break.",
      inputSchema: noInput,
      annotations: WRITES,
    },
    () => answer(() => pomodoros.finish()),
  );

  server.registerTool(
    "current_state",
    {
      description:
        "Get the active pomodoro, the step of its routine, the work session and Tamarindo's mood.",
      inputSchema: noInput,
      annotations: READS,
    },
    () => answer(() => state.current()),
  );

  server.registerTool(
    "day_summary",
    {
      description:
        "Get one day, to write a summary: notes, pomodoros, work, tasks done that day and " +
        `tasks still pending. Up to ${MAX_NOTES} notes and ${MAX_TASKS} tasks of each kind: the ` +
        "totals count all. work is null when workday tracking is off.",
      inputSchema: summaryQuery,
      annotations: READS,
    },
    ({ date }) =>
      answer(() => {
        const day = summary.ofDay(date);
        return {
          ...day,
          ...limitNotes(day.notes),
          tasksDone: day.tasksDone.slice(0, MAX_TASKS),
          totalTasksDone: day.tasksDone.length,
          tasksPending: day.tasksPending.slice(0, MAX_TASKS),
          totalTasksPending: day.tasksPending.length,
          ...markDeleted(day.date),
        };
      }),
  );

  // Not registered means that it is neither listed nor callable.
  if (workday.status().enabled) {
    server.registerTool(
      "overtime_report",
      {
        description:
          "Get the overtime between two dates, by day and in total. " +
          "Separates normal work from planned updates.",
        inputSchema: overtimeQuery,
        annotations: READS,
      },
      (range) =>
        answer(() => ({ ...workday.overtimeReport(range), ...markDeleted(range.from) })),
    );
  }

  return server;
}

function limitNotes(notes: Note[]) {
  return { totalNotes: notes.length, notes: notes.slice(0, MAX_NOTES) };
}
