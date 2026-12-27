# Tamarindo

**Stay focused. Log off on time.**

[Versión corta en español](README.es.md)

<!-- GIF: save it as docs/demo.gif, and replace this image with it. -->
![Every animation of Tamarindo, on a light and on a dark background](src/desktop/assets/vista-previa.png)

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
| Windows (x64) | `.exe` | **Not tested** |
| macOS (Apple Silicon) | `.dmg` | **Not tested** |

"Not tested" means that the automated tests run on that system, but nobody has used the app there yet.

**The packages are not signed**, so Windows and macOS will warn you or block the app. Check the file first. Download `SHA256SUMS` to the same folder:

```bash
sha256sum --check --ignore-missing SHA256SUMS       # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS   # macOS
```

On Windows, compare the result of `Get-FileHash <file>` in PowerShell with the line in `SHA256SUMS`.

Then:

- **Linux:** `chmod +x tamarindo-*.AppImage`, and open it.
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
- **Express.** It used less memory and started faster than the other option, and the rules do not depend on it.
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

Measured on the AppImage with temporary data, just before 1.0.0. Each cell is the median and, in parentheses, the worst case.

- **Computer:** Intel Core i5-1135G7 (8 threads), 11 GB of memory, Linux 6.18 (Manjaro), Electron 45.8.2. December 2026.
- **Large database:** 10,000 notes, 5,000 tasks, 5,000 pomodoros and two years of workdays.

| Measure | Empty database | Large database |
| --- | --- | --- |
| Open the app | 2026 ms (2195 ms) | 1468 ms (1490 ms) |
| Open the panel | 139 ms (258 ms) | 169 ms (292 ms) |
| Search the notes, almost all match | 13 ms (31 ms) | 82 ms (110 ms) |
| Search the notes, few match | 13 ms (15 ms) | 47 ms (63 ms) |
| History of the week | 14 ms (29 ms) | 40 ms (46 ms) |
| Export two years to CSV | 4 ms (11 ms) | 449 ms (569 ms) |

These are single readings, or percentiles where it says so:

| Measure | Empty database | Large database |
| --- | --- | --- |
| CPU at rest, 5 minutes | 0.09 % | 0.09 % |
| Memory at rest | 275 MB | 273 MB |
| Memory with the panel open | 322 MB | 425 MB |
| Memory after opening and closing the panel 200 times | 323 MB | 417 MB |
| API, 1000 requests, p50 / p95 | 2.6 / 5.2 ms | 9.0 / 37 ms |
| MCP, 1000 requests, p50 / p95 | 3.7 / 6.7 ms | 11 / 40 ms |

The search does not count the pause of 150 ms while you type. The CSV does not count the time to choose a folder.

To repeat it on Linux, without touching your data:

```bash
npm run package:linux
npm run measure             # about 10 minutes
npm run measure -- --quick  # fewer repetitions
```

## Known limits

- Windows and macOS are not tested, and the packages are not signed.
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

The code, the tests and the pixel art were made with AI coding agents, mainly Claude Code. A person chose what to build, set the rules, reviewed the work and used the app. The rules that the agents follow are in [CLAUDE.md](CLAUDE.md).

## Contributing

Found a bug or have an idea? Open an [issue](https://github.com/roman-vue/tamarindo/issues). Pull requests are welcome.

Issues are public: do not paste tokens or private notes, and check your logs and screenshots before you share them.

## License

[MIT](LICENSE), for the code and the pixel art. The GitHub icon comes from [Octicons](https://github.com/primer/octicons) (MIT, © GitHub Inc.) and is a trademark of GitHub.
