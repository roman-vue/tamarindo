# Tamarindo: design

A local desktop companion: notes, tasks, pomodoro and work hours, with a character that reacts and an MCP server for your AI.

**The idea in one sentence:** one local API with several clients: the window, the AI through MCP and, later, a phone.

## Identity
**What it is:** the desktop companion that helps you focus and tells you when to stop.

**Slogan**
- ES: "Trabaja con foco. Cierra a tiempo."
- EN: "Stay focused. Log off on time."

**Why it exists:** when you work with AI it is easy to lose track of time and finish late at night, with no record of those hours. Tamarindo keeps what you did, and slows you down.

**Character:** a cotton-top tamarin, a monkey that only lives in the north of Colombia. The name joins the fruit, *tamarin*, and a wink to the virtual companions of the nineties.

**Careful with the message:** the species is critically endangered and is a victim of the wildlife trade. In every text it is a "companion" ("compañero"), and the README links to Proyecto Tití. The name and the logo do not use the brands of other products.

**Personality:** calm, curious and direct. Soft humor. It never scolds, blames or congratulates anyone for working more.

**How it speaks:** at most 12 words, informal, without emojis. In Spanish and in English.

| Moment | ES | EN |
| --- | --- | --- |
| A pomodoro starts | "Listo. Solo esto por 25 minutos." | "Okay. Just this for 25 minutes." |
| A pomodoro ends | "Una menos. Estira un rato." | "One down. Go stretch." |
| A break starts | "Descansa 5 minutos. Yo te aviso." | "Rest for 5 minutes. I'll let you know." |
| Routine complete | "Rutina completa. Eso era todo." | "Routine complete. That was all." |
| Outside the schedule | "Ya son las {hora}. ¿Cerramos?" | "It's {time} already. Wrap up?" |
| A long time without focus | "¿En qué andas? Empecemos con algo pequeño." | "What are you on? Let's start small." |

**Colors**
| Use | Color |
| --- | --- |
| Text and outline | #1F2A24 |
| Background and crest | #FBF7EE |
| Brand (tamarind) | #8A4B2A |
| Focus (forest) | #2F6B4F |
| Overtime (sunset) | #E39A3B |

**Drawing:** pixel art of 64×64, shown at x2 or x3. The white crest is the main feature and also shows the mood: normal, raised, fallen or messy. The logo is the head from the front, clear at 16 px.

**Performance:** from 4 to 6 frames for each animation, only when the look changes. Nothing is animated at rest.

**Font:** the one of the system.

## Sprites
**Files**, in `src/desktop/assets/`:
- `tamarindo.png`: a sheet of 384×512 with a transparent background and frames of 64×64.
- `tamarindo.json`: the row, frames, times and resting frame of each state. The names are in Spanish.

| Row | State | Frames | Times (ms) | Rest | Crest | Animation |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | calm (`tranquilo`) | 4 | 120, 90, 120, 150 | 0 | normal | blinks |
| 1 | happy (`feliz`) | 6 | 100 each | 5 | raised | jumps with the arms up |
| 2 | tired (`cansado`) | 5 | 250, 300, 500, 300, 250 | 4 | messy | yawns and nods |
| 3 | sad (`triste`) | 4 | 250, 250, 300, 300 | 3 | fallen | hugs itself and drops a tear |
| 4 | focused (`concentrado`) | 6 | 150, 120, 120, 120, 120, 150 | 5 | normal | works on a laptop |
| 5 | break (`descanso`) | 5 | 200, 250, 500, 250, 200 | 4 | normal | drinks from a cup |
| 6 | greeting (`saludo`) | 6 | 120 each | 5 | normal | waves |
| 7 | celebration (`celebra`) | 6 | 120, 110, 140, 110, 140, 200 | 5 | raised | jumps with confetti |

Frames are numbered from 0, from left to right.

**The look that stays** (the first rule that matches wins)
1. **Tired:** there is an active normal workday outside the schedule.
2. **Focused:** there is an active focus, from a routine or "Free". It goes on after the time ends, until you finish or cancel it.
3. **Break:** a short or long break is running, until it gets to 0:00, or is skipped or cancelled. One that waits for your click has not started.
4. **Happy:** a focus ended in the last 30 minutes.
5. **Sad:** a normal workday with more than 3 hours without pomodoros.
6. **Calm:** everything else.

This is only how it looks. The mood, `/state` and MCP do not change.

**Animations that play once** (then the look continues)
- **Greeting:** when the app opens and each time Tamarindo is shown again: "Show", the tray icon or opening the app again.
- **Celebration:** when a whole routine is completed. If Tamarindo is hidden, it is not kept for later.
- If the look changes during one of them, it ends and then plays the row of the new look. If not, it goes to its resting frame.
- The celebration wins: it replaces a greeting, and a greeting does not interrupt it.
- Dragging stops any animation and shows the resting frame. Nothing is animated until the drop, and a greeting or celebration that arrives meanwhile is lost.
- With `prefers-reduced-motion` they are skipped.

**Rules for the code**
1. Position of each frame: `x = frame * 64`, `y = row * 64`.
2. When the look changes, play its row once and stay on the resting frame. No loops and no active timers at rest.
3. If another look arrives in the middle of the animation of a look, cancel it and start the new one.
4. Scale only by whole numbers (x2 or x3), with `image-rendering: pixelated`.
5. With `prefers-reduced-motion`, show the resting frame at once.
6. Read times and rows from the JSON; do not write them in the code.

**Jump on click**
- The current frame goes up 1, 2, 3, 3, 2 and 1 pixels of the sprite, with 50 ms for each step. Then no timer is left.
- It does not change the look. It does not jump during an animation, because some frames touch the top edge.
- Another look, a greeting, a celebration or a drag cancels it. Dragging does not jump, and neither does `prefers-reduced-motion`.

**Size for each monitor**
- The same size in pixels is different on each screen: 128 px are 22.9 mm on a 14" monitor and 35.1 mm on a 24" one, both with 1920×1080 and scale 1.
- The right click menu offers x2 or x3, and remembers it for each monitor. Default: x2.
- On another monitor it changes when it is dropped: it grows from the feet and always stays inside the screen.

**Shadow**
- On Linux, Tamarindo and the bubble are `dock` windows, so compositors like picom do not draw a shadow box around them.
- That is why Tamarindo is on every workspace and not in the task bar. The panel is a normal window.

## Scope of version 1
- Notes: create, list, search by text, edit, mark as done, archive and restore.
- Tasks: add, mark as done, edit and delete, at any time.
- Pomodoro: start with one click, finish, cancel. A task is not required. Alone ("Free") or in routines with rounds and breaks.
- Workday (optional, off by default): start and finish; overtime calculated from your schedule.
- History by week: see it, correct workdays, export to CSV and decide how long it is kept.
- Tamarindo with 6 looks, a greeting and a celebration.
- An MCP server with 7 tools.
- Connect an AI from Settings: Claude Code with one click; OpenCode and Codex with steps to copy.
- Summary of the day: the app gives the data, and your AI writes it.
- Language: automatic, Spanish or English.

Version 1 is closed. New ideas go to the list below.

## Later (version 2), in this order
1. Search by meaning with Ollama (local RAG).
2. An old phone as a panel of buttons.
3. A chat inside the window of Tamarindo.
4. "What are you on?" from time to time, and detecting the active app.
5. Summary of calls (audio for each system, and the consent of everyone in the call).

## Architecture
```
Window (Electron) ───HTTP──┐
AI (Claude Code…) ───MCP───┼─► Local server ─► Services ─► SQLite
Phone (v2) ──────────HTTP──┘   127.0.0.1
```
- **Stack:** TypeScript, Express, SQLite, the official MCP SDK, Electron, Vitest.
- **HTTP framework:** Express. It uses less memory, starts faster, and the rules already live in `src/core`.
- **Only one process opens the database.** The API and MCP call the same services; no business rule is repeated.
- **The services announce each saved change** (`src/core/changes.ts`). They only say what changed; the window reads the data through HTTP. So it reacts to the AI without asking more often.
- **The server works without Electron**, so it is tested alone.
- MCP goes over HTTP in `/mcp`. For Windows there is also a stdio bridge (see "The stdio bridge").

## Folders
```
src/
  core/      rules: notes, tasks, pomodoro, workday, mood (no HTTP, MCP or Electron)
  db/        schema and repositories
  server/    HTTP API, authentication, /mcp
  bridge/    passes MCP messages from stdio to /mcp
  desktop/   Electron: windows, tray, character
tests/
```

## Data model
| Table | Fields |
| --- | --- |
| notes | id, content, tags, created_at, updated_at, done_at, archived_at |
| tasks | id, content, created_at, created_routine, created_session_id, done_at, done_routine, done_session_id |
| pomodoros | id, routine, planned_minutes, started_at, ended_at, status |
| routines | id, name, focus_minutes, short_break_minutes, long_break_minutes, rounds |
| active_routine | a copy of the routine in progress, round, step, break_started_at (one row at most) |
| work_sessions | id, kind (normal or update), started_at, ended_at, edited_at |
| work_schedule | weekday, start_time, end_time |
| settings | key, value |

- Dates in UTC; shown in local time.
- At most one active pomodoro and one active workday.
- Overtime and mood **are calculated**, not stored.
- Overtime: every part of a workday outside the schedule of that day. A day without a schedule counts in full.
- Tracking the workday is optional and starts off. It is stored in `settings`.
- There is no initial schedule: the user must give one to turn it on. It can be edited later.
- The first time, the app asks if you want to track it. "No" is the default answer, and it is saved, so it does not ask again.
- While it is off, the actions for workdays and overtime give a clear error. Turning it off keeps the data, and fails if there is an active workday.
- Only the current schedule is stored: if it changes, the reports of past days are calculated again.
- A day can have several workdays (for example, 7:30–18:00 and 20:00–22:00). The time between them does not count.
- The day depends on the local time, not on UTC: in Colombia, 20:00 is already the next day in UTC.
- If you start a workday outside the schedule, the app asks if it is an update.
- The report keeps the hours of updates apart. It records time; it does not decide if it is paid.
- If the app closes with an open workday, it asks later what time you finished.
- If all the overtime is from updates, the panel shows the total and a short note. It does not repeat the number.

### Panel
- Fixed order: pomodoro, tasks, note, workday, history. During a focus, only the top part changes.
- "▶" starts the last routine used; if it is gone, the first one. "Other" shows the rest, "Free" and editing routines.
- The search and the full lists are in "See all" (tasks) and "See notes".

### Settings
- "Back" is at the top. Every setting is saved at once, except the workday: its "Save" is inside that part, and only appears when something there changed.
- At the end there is an invitation to GitHub, with the version of the app. The address is fixed and the main process opens it: the page does not send any address, and the AI cannot use it.

### Language
- Automatic (default), Español or English. It changes everything at once, without a restart, and is remembered.
- Automatic uses the language of the system; if it is not Spanish, English.
- What the user writes is never translated, and neither are the names of the routines.
- The value is in the database. A copy in `electron/language` is only for the message of a failed start.

### Tasks
- A note is something to remember. A task is what you do.
- It is added with the button or with Enter at any time, also without a pomodoro or a workday. The pending ones stay for the next session.
- It remembers the routine and the workday where it was created and where it was done. If you delete the routine, it keeps the name. If you delete the workday, it keeps only the date.
- Finishing a pomodoro does not mark any task. A task that is unmarked is pending again.
- The panel shows the last 5 pending ones. One that you mark stays crossed out in its place until you close the panel; one click brings it back.
- The AI can only add one, when it starts a pomodoro with a task. If there is already a pending one with the same text, it is not repeated.

### Notes: pending, done and archived
- "Done" and "archived" are independent. A restored note comes back as it was.
- An archived note cannot be edited or marked: it must be restored first.
- The panel only has the field to save one. "See notes" opens the three lists, with search and editing.
- Each list starts with the last one that got there.
- The full lists of notes and tasks draw 50 rows. "See more (50 of 1200)" adds 50 more; the total counts every result, and the keyboard goes on from the first new row.
- While you edit a note, the changes of the AI do not touch what you write.
- If you close the panel while you edit, it opens again in the editor with your text. That draft only lives in memory. Save, Cancel or Escape removes it.

### Pomodoro routines
- A routine is only focus and breaks. It has no task, and starts with one click.
- It has a name, minutes of focus, short break and long break, and rounds. The user creates, edits and deletes them.
- A new database has three, in the language of the app: Coding (4 × 25, breaks of 5 and 15), Studying (2 × 50, breaks of 10 and 20) and Quick (1 × 15, no break). In Spanish: Programar, Estudiar and Rápido. They are never renamed later, and a deleted one does not come back.
- "Free" is one pomodoro with any length. It is not a routine, so no routine can have that name.
- Limits: focus from 1 to 180 minutes, breaks from 0 to 60 (0 is no break), from 1 to 12 rounds, and names that do not repeat.
- The short break goes between rounds; the long one, after the last.
- The app tells you when a focus or a break ends. The next step starts with a click, never alone. A second click on the same step is rejected.
- With each of those notifications it plays two short notes, once, also while Tamarindo is hidden. *Settings* turns them off. The app makes the sound, without an audio file, and the notification of the system is silent, so it never sounds twice. If you close the app at 0:00 without finishing, it tells you again when it opens.
- A break can be skipped. After the last step, the panel says that the routine is complete.
- Cancelling stops the routine and keeps the finished rounds. If the focus already got to 0:00, that round counts too. In "Free" it does not: it is cancelled.
- With a routine in progress, also during a break, no other pomodoro can start.
- Only a focus is stored as a pomodoro. A break does not count for the mood or the summary.
- A copy of the routine is saved at the start: editing or deleting it does not change the one in progress or the past pomodoros.
- The current step is in the database, so it is the same after closing and opening the app.

### History
- It shows a week, from Monday to Sunday, day by day and with the total: pomodoros, workdays, normal overtime, update overtime and done tasks.
- A task is on the day when it was done. A pomodoro shows its routine; the ones from before version 6 of the database did not save it.
- "Previous" goes to the nearest week with data. You can always go back to the current one.
- Focus is the real time, up to the planned time: a forgotten pomodoro does not add hours. Cancelled ones are not shown.
- The start or end of a finished workday can be corrected, or the workday deleted with a second click. It cannot overlap another one or end in the future.
- A corrected workday is marked as "edited", also in the CSV.
- With tracking off, the saved workdays can be seen and exported, but not corrected or deleted by hand.
- The AI cannot correct, delete or export it, or change how long it is kept.

**CSV**
- The user chooses this week, the last one or two dates. Only finished things are there.
- One row for each pomodoro, for each day of a workday, so each day adds up, and for each done task. Tasks have no minutes and use the last two columns: "Created in" and "Done in". Each row has the time zone and its difference from UTC.
- It uses ";" in Spanish and "," in English. A text that Excel would read as a formula gets an apostrophe in front.
- The user chooses the folder. If the file exists, it asks once before replacing it. Only the user can read it.

**How long it is kept**
- 4, 8 or 26 complete weeks before the current one, or forever. Default: 8.
- It only deletes finished workdays, finished or cancelled pomodoros and done tasks. Never pending tasks, notes, routines or anything active.
- The question counts the cancelled ones and says how many. They are not in the CSV.
- Before the first deletion, and when a shorter time is chosen, it shows what will be deleted, offers to export it and waits for a "yes". That "yes" is only for what was shown.
- "Not now" deletes nothing: it asks again another day. If a shorter time is chosen and there is nothing to delete yet, the first deletion also asks.
- After the "yes" it deletes by itself, when the app opens and each hour.
- A workday cannot be corrected to a date that would be deleted at once.
- What is deleted is overwritten in the database, but the copies from before an upgrade keep it. They are not cleaned by themselves; the app says where they are.
- The reports for the AI say since when there is data, so it does not read "0 hours" in deleted weeks.

### Upgrading the database
- Before it upgrades an existing database, the app saves a copy in the same folder: `tamarindo-v<version>-<date in UTC>.db`.
- Only the user can read the copy. The last 3 are kept.
- If the copy fails, the database is not upgraded, and the app explains it when it opens.
- An older app does not open a database that was already upgraded.
- Version 4 only adds `routines` and `active_routine`. Version 5 only adds `edited_at` to `work_sessions`.
- Version 6 creates `tasks` and moves the task of each pomodoro there, without losing any text:
  - Finished: a done task, with its dates and its workday. Cancelled, active or from a routine in progress: pending.
  - Several rounds in a row with the same text, less than 3 hours apart, are one task. One that was cancelled many times is pending only once.
  - The "yes" for deleting history did not include tasks, so it asks again.

### Closing the app
- Once Electron is ready, always with `app.quit()`. `app.exit()` does not wait for the network process of Chromium. In the AppImage, the files disappear with the main process, and the process that is left dies with `SIGBUS`.

## API
```
POST   /notes            GET  /notes?q=&status=pending|done|archived
PATCH  /notes/:id        POST /notes/:id/archive
POST   /notes/:id/done   POST /notes/:id/undone
POST   /notes/:id/restore
GET    /tasks?status=pending|done     POST /tasks
PATCH  /tasks/:id        DELETE /tasks/:id
POST   /tasks/:id/done   POST /tasks/:id/undone
GET    /pomodoros/last-routine
POST   /pomodoros        POST /pomodoros/current/finish
POST   /pomodoros/current/cancel
POST   /pomodoros/current/next        POST /pomodoros/current/skip-break
GET    /routines         POST /routines
PUT    /routines/:id     DELETE /routines/:id
POST   /workday/start    POST /workday/finish
GET    /state            GET  /summary?date=
GET    /overtime?from=&to=
GET    /schedule         PUT  /schedule
GET    /settings         GET  /health (no token)
GET    /settings/language             PUT    /settings/language
GET    /settings/sound                PUT    /settings/sound
POST   /settings/workday/enable
POST   /settings/workday/disable
POST   /settings/workday/decline
GET    /companion/sizes  PUT  /companion/sizes
GET    /history?from=&to=             GET    /history/week?date=
PATCH  /work-sessions/:id             DELETE /work-sessions/:id
GET    /retention        PUT  /retention
GET    /retention/preview?weeks=      POST /retention/postpone
GET    /mcp-access       POST /mcp-access/change-token
POST   /mcp-access/close-invitation
```

Without `status`, `GET /notes` returns the pending and the done ones.

`next` and `skip-break` receive the step that the user sees (`round`, `step`, `waiting`). If it already changed, they answer 409.

## MCP tools
| Tool | What it does |
| --- | --- |
| create_note | Saves a note with tags |
| search_notes | Searches by text: up to 20 notes, newest first, and the total |
| start_pomodoro | Starts one by minutes, or the first round of a routine by its name. The task is optional and is added to the pending ones |
| finish_pomodoro | Finishes the active one. In a routine, only the current focus: the user starts the break |
| current_state | The pomodoro, the step of the routine, the workday and the mood of Tamarindo |
| day_summary | Notes, done and pending tasks (up to 20 of each, and the totals), pomodoros and hours, so the AI can write about them |
| overtime_report | Overtime between two dates. It only exists while the workday is tracked |

The AI cannot edit, mark as done, archive or restore notes, or change the workday. It cannot mark, edit or delete tasks, create, edit or delete routines, or start or skip breaks. Only you can, in the app. It does see which ones are done.

- `/mcp` uses its own token (the file `mcp-token`, or `mcp-token-<8 letters and numbers>` after a change). The one of the API does not work there, and the one of MCP does not work in the API.
- The limit of 20 notes and tasks is only for MCP; the API returns all of them.
- If you turn the workday on with an AI connected, `overtime_report` appears when it connects again.

### Connecting an AI
The assistant is *Settings > Connect an AI*:

1. **Choose:** the three programs and the state of each one. If none is installed, it says so and can look again.
2. **Confirm:** the exact commands, or the steps to copy.
3. **Result:** it tests the connection by itself. It suggests something to ask the AI, or says what to do.

The panel offers it once, after the question about the workday, and only if no AI has used Tamarindo. Any answer counts, also closing the panel. Then it is only in Settings.

On Linux:

| Program | How it connects | How it reads the token |
| --- | --- | --- |
| Claude Code | The app uses `claude mcp add-json` and `claude mcp remove` | `headersHelper` reads the file for each connection |
| OpenCode | Steps to copy, depending on what its version accepts | `{file:…}` in its settings |
| Codex | Steps to copy: its command only accepts the token in an environment variable | `http_headers_helper` reads the file |

On Windows, the three start the stdio bridge, which reads the token:

| Program | How it connects |
| --- | --- |
| Claude Code | The app uses `claude mcp add` and `claude mcp remove` |
| Codex | The app uses `codex mcp add` and `codex mcp remove` |
| OpenCode | Steps to copy: it has no command to remove a connection |

- The app never writes the settings of those programs. It only runs their official commands, without a shell.
- npm installs a `.cmd` on Windows, which only runs with a shell. The app looks for the real `.exe` next to it. If there is none, it shows the steps, written for PowerShell.
- First it shows the exact commands and waits for a "yes", which is only for what was shown. If something changed meanwhile, it runs nothing.
- If there is already a connection with that name, it says so and asks. Replacing is removing and creating again: if the second step fails, it says that the old one is gone.
- The connection is called `tamarindo`; in development, `tamarindo-dev`, so it does not replace the real one.
- The commands and the steps have the path of the token file, never the token. The page does not receive it either, and the output of the programs does not go to the logs.
- The test makes a real MCP request and then asks the program. It only says "It works" if the program confirms it. Codex has no way to check it, and the app says so. Claude Code does not start the bridge from a folder that you never trusted there, and then the test says that it could not be checked.
- On Windows, "connected" in the list means that the settings of the program are the ones of this Tamarindo. Codex, and Claude Code from a folder without trust, did not try them.
- "Change token" cuts off every AI. The new file has another name: with the same one, Claude Code would read it again and connect by itself.
- "Last used by an AI" only stores the time of the last tool used, at most once a minute. Testing the connection does not count.
- **Limit:** an AI with access to the terminal runs as your user and could read your files. Tamarindo only controls what it does through MCP.

### The stdio bridge
Only for Windows. The AI program starts `Tamarindo.exe` with `ELECTRON_RUN_AS_NODE=1`, and it runs `src/bridge` as Node, so the user does not need to install Node. The arguments are the address of `/mcp` and the exact path of the token file.

- While Tamarindo is open it only passes messages: each line of stdin is a request to `/mcp`, and only MCP messages go to stdout. It has no rules and does not use the MCP SDK, so it stays light.
- It only accepts an address like `http://127.0.0.1:4780/mcp`, so the token never leaves the computer.
- It reads the token for each message and never writes it. If the file does not have a token, it sends nothing. After "Change token" it stops working, like every other connection.
- It always accepts the connection. AI programs try it once, and would forget Tamarindo until they restart. If Tamarindo is closed, does not answer or does not accept the token, the bridge answers by itself, with a fixed list of tools (`src/bridge/tools.ts`). Only using a tool says what is wrong. The exception is a program that only speaks the newest protocol (2026-07-28): while Tamarindo is closed it cannot connect, because the bridge asks for the older handshake.
- It tries again with each message, so it works when Tamarindo opens, without connecting again. Then it tells the AI that the list of tools changed, if the AI got the fixed one when it connected.
- The fixed list always has `overtime_report`. The server only has it while the workday is tracked, so without tracking it gives an error. A test compares both lists.
- It ends when the AI program closes stdin.
- An update can start with the app and the bridge open: the installer closes what runs from its folder. The path of the bridge does not change, so the settings of the AI programs still work. CI checks it from the published version and between two newer ones, also while something opens the bridge again.
- The installer has three steps, in Spanish or English: welcome, "Is everything ready?" and the end, which opens Tamarindo. It is only for the current user. The second step checks the version of Windows, the space, the permission to write and what is open, and changes nothing.
- If it fails, it says why and offers to report it. That opens a form of GitHub with the version of Tamarindo, the version of Windows and the step. It never sends anything alone, or adds names, folders, notes or the token.
- While it updates, the installer gives `Tamarindo.exe` another name, so nothing can open it (`installer/installer.nsh`). If the update fails, the old version is whole again. **Limits:** if another program blocks a file, a message of electron-builder first says that Tamarindo cannot be closed, even if it is closed. And if the folder of the user has an apostrophe, the installer does not see what is open, and the update may fail and ask to try again.
- Linux connects as before, without the bridge.

## Summary of the day
- It uses the local day: created notes, finished pomodoros, tasks done that day, the ones still pending and, while it is tracked, the time worked and the overtime.
- A pomodoro counts on the day when it ended. An active workday counts until now.
- Archived notes are not there.
- It only returns data; your AI writes the text.

## Mood of Tamarindo (the first rule that matches wins)
1. **Tired:** an active normal workday outside the schedule. The exact end time already counts as outside. It does not apply to an update: that was planned.
2. **Happy:** you finished a pomodoro in the last 30 minutes, minute 30 included.
3. **Sad:** an active normal workday and more than 3 hours since it started or since the last finished pomodoro, whichever is later. Never with an active pomodoro or during a break. A break that waits for your click has not started.
4. **Calm:** the rest.

With tracking off, Tamarindo is only happy or calm: rules 1 and 3 need an active workday.

## Security
- It listens only on `127.0.0.1`.
- A random token, created on the first start and required by the API. MCP has its own, so the AI cannot use the other routes.
- `Host` and `Origin` are checked, so a website open in the browser cannot use the API.
- Every input is validated, and the queries have parameters.
- **The `runAsNode` fuse is on, only in the Windows package.** The bridge needs it: without it, `Tamarindo.exe` ignores `ELECTRON_RUN_AS_NODE`. The risk: another program of your user can start `Tamarindo.exe` to run its own code under the name of Tamarindo, and a firewall or an antivirus that trusts the app would trust that code too. It does not give more permissions: that program could already run code and read your files. The other fuses do not change, and Linux keeps this one off.
- It does not record keys or take screenshots.
- If you connect a cloud AI, what it reads leaves your computer. Do not keep confidential data or passwords in the notes.

## Tests that are not negotiable
Overtime, with an example schedule from 7:30 to 17:00 and the zone America/Bogota:

| Case | Workdays | Expected overtime |
| --- | --- | --- |
| Normal day | Monday 7:30–17:00 | 0 h |
| Late exit | Monday 7:30–18:00 | 1 h |
| Back at night | Monday 7:30–18:00 and 20:00–22:00 (update) | 3 h: 1 normal and 2 of updates, all on Monday |
| Early start | Tuesday 7:00–17:00 | 0.5 h |
| Saturday | Saturday 9:00–11:00 (update) | 2 h |
| Across midnight | Friday 22:00–00:30 (update) | 2.5 h: 2 on Friday and 0.5 on Saturday |

Others:
- Two pomodoros at once: the second one is rejected.
- A request without a token or with a foreign `Origin` is rejected.
- Upgrading an old database keeps all the data. Without a copy first, there is no upgrade.
- Upgrading from each old version does not lose the text of any task.
- The AI has no tools to edit, mark, archive or restore notes, or to mark, edit or delete tasks.
- A complete routine, with and without breaks: order of the steps, skipping, cancelling and double clicks.
- A break does not count for the mood or the summary, and Tamarindo is not sad during one.
- Editing or deleting a routine does not change the one in progress or the past pomodoros.
- The routine is the same after closing and opening the app in any step.
- Nothing old is deleted without a "yes", and never notes, pending tasks, routines or anything active.
- The limit of the history is the local Monday, tested in several time zones.
- Two workdays do not overlap after correcting one.
- Connecting an AI changes nothing without a "yes", uses no shell and never shows the token.
- After changing the token, the old one stops working at once, and also after a restart.
- After an update on Windows, the notes, the settings and the connection of the AI are still there.
- Both languages have the same texts.
