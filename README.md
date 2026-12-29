# Tamarindo

**Stay focused. Log off on time.**

[English](README.md) | [Español](README.es.md)

[![Tests](https://github.com/roman-vue/tamarindo/actions/workflows/ci.yml/badge.svg)](https://github.com/roman-vue/tamarindo/actions/workflows/ci.yml)

![Tamarindo starts a focus, takes a coffee break, and shows a note that Claude Code saved through MCP](docs/demo.gif)

## What it is

Tamarindo is a desktop companion that helps you focus and tells you when to stop. It keeps your notes, tasks, pomodoros and work hours in one place, on your computer. Your AI assistant can use it too, through MCP.

When you work with AI it is easy to lose track of time and finish late at night, with no record of those hours. Tamarindo remembers what you did, and slows you down.

The character is a cotton-top tamarin, a monkey that only lives in the north of Colombia. It is critically endangered, and one of the reasons is the illegal wildlife trade. That is why Tamarindo is a companion and not an animal to own. [Proyecto Tití](https://www.proyectotiti.com) works to protect the real ones.

## Features

- **Pomodoro:** starts with one click, alone or in routines with rounds and breaks.
- **Tasks and notes:** a task is what you do, and a note is something to remember.
- **Workday (optional, off by default):** counts your overtime from your own schedule, and keeps planned updates apart.
- **History:** see each week, correct a workday and export to CSV. It keeps 8 weeks by default, and asks before it deletes anything for the first time.
- **A companion that reacts:** six looks, a greeting and a small party when you complete a routine. It does not animate while it rests.
- **AI through MCP:** your assistant can save and search notes, use the pomodoro and read your day.
- **Spanish and English:** follows your system, or your choice in Settings.

## Install

Download the file for your system from [Releases](https://github.com/roman-vue/tamarindo/releases).

| System | File | Status |
| --- | --- | --- |
| Linux (x64) | `.AppImage` | Tested on Manjaro with X11 |
| Windows (x64) | `.exe` | Tested on Windows 10 for a full workday |
| macOS (Apple Silicon) | `.dmg` | **Beta:** looking for testers |

On macOS the automated tests pass, but nobody has used the app there yet. If you try it, [tell me how it went](https://github.com/roman-vue/tamarindo/issues).

**The packages are not signed**, so Windows and macOS will warn you or block the app. Check the file first. Download `SHA256SUMS` to the same folder:

```bash
sha256sum --check --ignore-missing SHA256SUMS       # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS   # macOS
```

On Windows, compare the result of `Get-FileHash <file>` in PowerShell with the line in `SHA256SUMS`.

Then:

- **Linux:** right click the file, open *Properties > Permissions* and allow it to run as a program. Then double click it. In a terminal: `chmod +x tamarindo-*.AppImage`.
- **Windows:** in the SmartScreen warning, choose *More info* and *Run anyway*.
- **macOS:** try to open it once. Then go to *System Settings > Privacy & Security* and choose *Open Anyway*.

## Connect an AI

Open the panel, then *Settings > Connect an AI*. Tamarindo must be open while the AI uses it.

- **Claude Code:** one click. Tamarindo shows the exact commands and waits for your yes.
- **OpenCode and Codex:** steps to copy.

> Connecting an AI **does not work on Windows yet**: the commands and the steps are for Linux and macOS.

| Tool | What it does |
| --- | --- |
| `create_note` | Saves a note |
| `search_notes` | Searches your notes by text |
| `start_pomodoro` | Starts a pomodoro or a routine |
| `finish_pomodoro` | Finishes the current focus |
| `current_state` | Reads the pomodoro, the workday and the mood |
| `day_summary` | Reads your day, so the AI can write about it |
| `overtime_report` | Reads the overtime between two dates. Only while the workday is on |

Through MCP, the AI cannot edit, archive or restore notes, mark or delete tasks, change your workday or your history, or change any setting.

## Architecture

```text
Window (Electron) ──HTTP──┐
                          ├─► Local server ─► Core rules ─► SQLite
AI (Claude Code…) ──MCP───┘    127.0.0.1
```

| Folder | What is there |
| --- | --- |
| `src/core` | The rules. No Electron, HTTP or MCP |
| `src/db` | The schema and the repositories |
| `src/server` | The HTTP API and `/mcp`, both on top of the same rules |
| `src/desktop` | The window, the panel, the tray and the character |

The details are in [docs/design.md](docs/design.md).

## Main decisions, and why

- **One local server with several clients.** The window and the AI use the same rules, so no rule is written twice.
- **Only one process opens the database.** There are no locks to fight for, and every change can be announced.
- **Express, not NestJS.** In a small test with 18 routes, Express used about 40 MB less memory and started faster. This app stays open all day, and its rules do not depend on the framework.
- **The SQLite that comes with Node.** There is no native module to compile for each system.
- **Another token for the AI.** It only opens `/mcp`, so the AI cannot use the rest of the API with it.
- **Overtime and mood are calculated, never stored.** They cannot contradict the data.
- **A copy before each database upgrade.** If the copy fails, the upgrade does not start.
- **Tamarindo never edits the settings of an AI program.** It only runs the official command, without a shell and after your yes.

## Privacy and security

- Everything stays on your computer: there is no account, no telemetry and no cloud.
- The server only listens on `127.0.0.1`, asks for a random token and checks `Host` and `Origin`, so a website cannot use it.
- It does not record keys or take screenshots. The logs never have the text of your notes or the token.
- **A cloud AI receives what it reads.** If you connect one, the notes and tasks that it asks for leave your computer. Do not keep passwords or confidential data in them.
- An AI with access to your terminal runs as you, and could read your files. Tamarindo only controls what goes through MCP.
- The data is not encrypted. On Linux and macOS, only your user can read the files.

## Performance

Measured on the AppImage, on a computer with an Intel Core i5-1135G7. The large database has 10,000 notes, 5,000 tasks, 5,000 pomodoros and two years of workdays.

| Measure | Empty database | Large database |
| --- | --- | --- |
| Open the panel (median) | 139 ms | 169 ms |
| Search the notes, almost all match (median) | 13 ms | 82 ms |
| CPU at rest | 0.09 % | 0.09 % |
| Memory at rest | 275 MB | 273 MB |

All the numbers, the worst cases and how to repeat them are in [docs/performance.md](docs/performance.md).

## Known limits

- The macOS version is a beta. On Windows, the pomodoro, the tasks and the notes were used for a full day, but the workday was not. The packages are not signed.
- Connecting an AI does not work on Windows yet.
- There is no package for Macs with Intel, and there are no automatic updates.
- With thousands of notes, a search that matches almost all of them can take a little more than 100 ms.
- Date fields and the folder dialog follow the language of the system, not the one in Settings.
- Only the current schedule is stored: if you change it, the overtime of past days is calculated again.
- The copies made before an upgrade can keep history that you deleted. Settings shows their folder.

## Development

You need Node.js 24 or newer.

```bash
npm ci
npx install-electron   # npm ci does not download the Electron binary
npm run desktop        # the app, with development data
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Only the server, on port 4781. Not at the same time as `npm run desktop` |
| `npm test` | All the tests, with temporary databases |
| `npm run typecheck` | Checks the types |
| `npm run package:linux` | Creates the AppImage in `dist/package/` |

Development uses its own folder and port, never your real data.

## Built with AI coding agents

The code, the tests and the pixel art were made with AI coding agents, mainly Claude Code. I chose what to build, set the rules, reviewed the plans and the results, and tested the app myself. The rules that the agents follow are in [CLAUDE.md](CLAUDE.md).

## Contributing

Found a bug or have an idea? Open an [issue](https://github.com/roman-vue/tamarindo/issues). Pull requests are welcome.

Issues are public: do not paste tokens or private notes, and check your logs and screenshots before you share them.

## License

[MIT](LICENSE), for the code and the pixel art. The GitHub icon comes from [Octicons](https://github.com/primer/octicons) (MIT, © GitHub Inc.) and is a trademark of GitHub.
