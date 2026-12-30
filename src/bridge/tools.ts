/**
 * The tools of the server, for when Tamarindo is closed. A test compares them, so
 * they cannot differ. overtime_report is always here: the server hides it while the
 * workday is not tracked, but an AI that never saw it could not use it later.
 */
export const TOOLS = [
  {
    name: "create_note",
    description: "Save a new note, with optional tags.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        content: {
          type: "string",
          description: "Text of the note",
        },
        tags: {
          type: "array",
          items: {
            type: "string",
          },
          description: "Short labels to group notes",
        },
      },
      required: ["content"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "search_notes",
    description: "Find notes by their text. Returns up to 20, newest first, and totalNotes with the number of matches.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        query: {
          type: "string",
          description: "Text to find in the notes. Ignores case and accents",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "start_pomodoro",
    description: "Start a pomodoro, or the first round of a saved routine. The task is optional. Fails if another one, or a routine, is active.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        task: {
          type: "string",
          description: "What the user will work on. Added to their pending tasks",
        },
        plannedMinutes: {
          type: "number",
          description: "Whole minutes, from 1 to 180. Default: 25",
        },
        routine: {
          type: "string",
          description: "Name of a saved routine, with its own minutes and breaks. Not with plannedMinutes",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "finish_pomodoro",
    description: "Finish the active pomodoro. Fails if there is none. In a routine it finishes only the current focus: the user starts the break.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "current_state",
    description: "Get the active pomodoro, the step of its routine, the work session and Tamarindo's mood.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "day_summary",
    description: "Get one day, to write a summary: notes, pomodoros, work, tasks done that day and tasks still pending. Up to 20 notes and 20 tasks of each kind: the totals count all. work is null when workday tracking is off.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        date: {
          type: "string",
          description: "Local date, as YYYY-MM-DD. Default: today",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "overtime_report",
    description: "Get the overtime between two dates, by day and in total. Separates normal work from planned updates.",
    inputSchema: {
      type: "object",
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        from: {
          type: "string",
          description: "Local date, as YYYY-MM-DD",
        },
        to: {
          type: "string",
          description: "Local date, as YYYY-MM-DD",
        },
      },
      required: [
        "from",
        "to",
      ],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
];
