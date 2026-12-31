# Tamarindo

A local desktop companion: notes, tasks, pomodoro and work hours. One local server with several clients: the Electron window and any AI through MCP.

- This repo is the project **Tamarindo**, even if the folder is a worktree with another name.
- The full design is in `docs/design.md`. Read the section of your task before you propose changes. If something contradicts the design, ask.

## Stack
- Strict TypeScript, Node.js, Express, SQLite, Vitest, the official MCP SDK, Electron.
- HTTP framework: Express. It uses less memory, starts faster, and the rules already live in `src/core`.

## Architecture
- `src/core`: business rules. It does not import Electron, HTTP or MCP.
- `src/db`: schema and repositories. Only the server opens the database.
- `src/server`: the API and `/mcp`. Both call the services of `core`; they do not repeat rules.
- `src/desktop`: the window and the character. It reads and changes data only through HTTP; `onChange` of the server only says what changed.

## Rules that must not break
- Dates are stored in UTC. The day of a workday depends on the local time (America/Bogota in the tests).
- Overtime and mood are calculated, not stored.
- At most one active pomodoro and one active workday.
- The server listens only on `127.0.0.1`, requires a token, and checks `Host` and `Origin`.
- The AI cannot edit, mark as done, archive or restore notes, or change the workday. It cannot mark, edit or delete tasks. It cannot correct, delete or export the history, or change how long it is kept. It cannot connect or disconnect programs, or change the token, the language or the sound.
- The settings of other AI programs are never edited by hand: only with their official command, without a shell and after a "yes". In the tests, always with temporary settings.
- Old history is only deleted after a "yes" to what was shown. Never notes, pending tasks, routines or anything active.
- A copy is saved before an existing database is upgraded. If the copy fails, there is no upgrade.
- Do not record keys or screenshots. Do not write the content of notes or the token in the logs.
- The pages never send an address to open. The main process opens only the fixed one.
- In every text, Tamarindo is a "companion" ("compañero" in Spanish).

## Language
- Code, comments, test names and documents are in English. `README.es.md` is the exception.
- The app has every text in Spanish and in English. What the user writes is never translated.

## Tests
- Every business rule has its test. The overtime cases are in `docs/design.md`.
- A bug fix starts with a test that fails.
- Do not change a test only to make it pass.
- Use a temporary database, never the real one.

## Commands
- `npm ci`: installs the dependencies, but not the Electron binary.
- `npx install-electron`: downloads that binary. Needed once after `npm ci`, before `npm run desktop`.
- `npm run dev`: local server with development data, never the real data, on port 4781. It restarts when the code changes.
- `npm run desktop`: builds and opens the window in development. It starts its own server on 4781, so it does not run together with `npm run dev`.
- `npm run package:linux`: creates the AppImage in `dist/package/`. The packaged app uses the real data and port 4780.
- `npm run test:watch`: tests in watch mode.
- `npm test`: all the tests, once.
- `npm run typecheck`: checks the types.

## Scope
Version 1 is closed. New ideas go to "Later" in `docs/design.md`; they are not built without a decision.
