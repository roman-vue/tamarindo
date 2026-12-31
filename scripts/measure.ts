/**
 * Measures the packaged app with an empty and with a large database, in Linux.
 * Everything runs in a temporary folder: it never opens the real data.
 * Use it with "npm run package:linux && npm run measure".
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, release, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { History } from "../src/core/history.ts";
import { historyToCsv } from "../src/core/history-csv.ts";
import { addDays } from "../src/core/time-zone.ts";
import { openDatabase } from "../src/db/database.ts";
import { messagesFor } from "../src/desktop/messages.ts";

const quick = process.argv.includes("--quick");
const REST_MS = quick ? 10_000 : 5 * 60_000;
const STARTS = quick ? 2 : 5;
const SAMPLES = quick ? 5 : 20;
const CYCLES = quick ? 20 : 200;
const REQUESTS = quick ? 100 : 1000;
const DAY_MS = 86_400_000;
/** The search of the app waits this long after the last key. */
const TYPING_PAUSE_MS = readTypingPause();

const LARGE = { notes: 10_000, tasks: 5_000, pomodoros: 5_000, days: 730 };
const NONE = { notes: 0, tasks: 0, pomodoros: 0, days: 0 };
/** In every note, and in one of each thousand. */
const COMMON = "reunion";
const RARE = "presupuesto";

const packages = resolve("dist/package");
const appImage = readdirSync(packages).find((name) => name.endsWith(".AppImage"));
if (!appImage) throw new Error("There is no AppImage. Run: npm run package:linux");
const root = mkdtempSync(join(tmpdir(), "tamarindo-measure-"));
const running = new Set<App>();

async function main(): Promise<void> {
  const setups = [
    { name: "empty", size: NONE, port: 4796, debugPort: 9336 },
    { name: "large", size: LARGE, port: 4797, debugPort: 9337 },
  ].map((setup) => ({ ...setup, home: join(root, setup.name) }));
  for (const { home, size } of setups) seed(home, size);

  // First, with nothing else running.
  const starts = [];
  for (const setup of setups) {
    const times: number[] = [];
    for (let run = 0; run < STARTS; run++) {
      const app = await startApp(setup);
      times.push(app.startMs);
      await app.stop();
    }
    starts.push(times);
    log(`${setup.name}: started ${STARTS} times`);
  }

  // Both rest at the same time: each one only counts its own processes.
  const apps = [];
  for (const setup of setups) apps.push(await startApp(setup));
  log(`resting for ${REST_MS / 1000} s`);
  const rests = await Promise.all(apps.map(measureRest));

  const results = [];
  for (const [index, app] of apps.entries()) {
    results.push({ starts: starts[index]!, ...rests[index]!, ...(await measureUse(app)) });
    log(`${setups[index]!.name}: done`);
    await app.stop();
  }
  report(results[0]!, results[1]!);
}

// --- The data

function seed(home: string, { notes, tasks, pomodoros, days }: typeof LARGE): void {
  const data = join(home, "data");
  mkdirSync(join(home, ".config"), { recursive: true });
  mkdirSync(data, { mode: 0o700 });
  const db = openDatabase(join(data, "tamarindo.db"));
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const span = Math.max(1, days) * DAY_MS;
  /** Spread over the two years, always in the past. */
  const spread = (i: number, count: number) => now - span + Math.floor(((i + 0.5) / count) * span);

  // Without these answers, the app opens its questions at the start.
  db.exec(`
    BEGIN;
    INSERT INTO settings VALUES ('workday_tracking', 'on'), ('retention_weeks', 'forever'),
      ('ai_invited', 'yes');
    INSERT INTO work_schedule VALUES
      (1, '07:30', '17:00'), (2, '07:30', '17:00'), (3, '07:30', '17:00'),
      (4, '07:30', '17:00'), (5, '07:30', '17:00');
  `);
  const insertNote = db.prepare(`
    INSERT INTO notes (content, tags, created_at, updated_at, done_at, archived_at)
    VALUES (?, '["trabajo"]', ?, ?, ?, ?)
  `);
  for (let i = 0; i < notes; i++) {
    const at = iso(spread(i, notes));
    const word = i % 1000 === 500 ? "Presupuesto" : "Notas";
    const text = `${word} de la reunión ${i}: revisar el código, llamar al equipo y enviar el informe.`;
    // 90 % pending, 7 % done and 3 % archived.
    insertNote.run(text, at, at, i % 100 >= 90 ? at : null, i % 100 >= 97 ? at : null);
  }
  const insertSession = db.prepare(
    "INSERT INTO work_sessions (kind, started_at, ended_at) VALUES (?, ?, ?)",
  );
  const today = new Date().setHours(0, 0, 0, 0);
  for (let day = days; day > 0; day--) {
    const midnight = today - day * DAY_MS;
    const weekday = new Date(midnight).getDay();
    if (weekday === 0 || weekday === 6) continue;
    insertSession.run("normal", iso(midnight + 7.5 * 3_600_000), iso(midnight + 17.5 * 3_600_000));
    if (weekday === 3) {
      insertSession.run("update", iso(midnight + 20 * 3_600_000), iso(midnight + 22 * 3_600_000));
    }
  }
  const insertPomodoro = db.prepare(`
    INSERT INTO pomodoros (routine, planned_minutes, started_at, ended_at, status)
    VALUES ('Programar', 25, ?, ?, ?)
  `);
  for (let i = 0; i < pomodoros; i++) {
    const end = spread(i, pomodoros);
    insertPomodoro.run(iso(end - 25 * 60_000), iso(end), i % 10 === 0 ? "cancelled" : "finished");
  }
  const insertTask = db.prepare(
    "INSERT INTO tasks (content, created_at, created_routine, done_at) VALUES (?, ?, 'Programar', ?)",
  );
  for (let i = 0; i < tasks; i++) {
    const at = iso(spread(i, tasks));
    insertTask.run(`Tarea ${i}: preparar la entrega del cliente`, at, i % 2 === 0 ? at : null);
  }
  db.exec("COMMIT");
  db.close();
}

// --- The app

interface AppOptions {
  home: string;
  port: number;
  debugPort: number;
}

type App = Awaited<ReturnType<typeof startApp>>;

async function startApp({ home, port, debugPort }: AppOptions) {
  const data = join(home, "data");
  const startedAt = Date.now();
  const child = spawn(
    join(packages, appImage!),
    [`--remote-debugging-port=${debugPort}`, "--lang=es"],
    {
      stdio: "ignore",
      detached: true,
      env: {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: join(home, ".config"),
        TAMARINDO_DATA_DIR: data,
        TAMARINDO_PORT: String(port),
      },
    },
  );
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  const app = {
    startMs: 0,
    debugPort,
    url: `http://127.0.0.1:${port}`,
    processes: () => descendantsOf(child),
    token: (prefix: string) => {
      const file = readdirSync(data).find((name) => name.startsWith(prefix))!;
      return readFileSync(join(data, file), "utf8").trim();
    },
    async stop(): Promise<void> {
      running.delete(app);
      const all = descendantsOf(child);
      child.kill("SIGTERM");
      await Promise.race([exited, sleep(8000)]);
      for (const pid of all) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // It ended by itself, as it should.
        }
      }
    },
  };
  running.add(app);
  const page = await openPage(debugPort, "app/?");
  // The first frame is only drawn when the window is shown.
  const shownAt = await page.runWhenLoaded<number>(`new Promise((done) => {
    const check = () => document.querySelector("#sprite")?.style.width
      ? requestAnimationFrame(() => done(Date.now())) : setTimeout(check, 2);
    check();
  })`);
  page.close();
  app.startMs = shownAt - startedAt;
  return app;
}

function descendantsOf({ pid }: ChildProcess): number[] {
  const parents = new Map<number, number>();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const stat = readProc(`/proc/${name}/stat`);
    // The name of the program may have spaces, so it reads after it.
    if (stat) parents.set(Number(name), Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]));
  }
  const found = [pid!];
  for (const parent of found) {
    for (const [child, itsParent] of parents) if (itsParent === parent) found.push(child);
  }
  return found;
}

function readProc(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** Shared memory counts once, split between the processes that use it. */
function memoryMb(app: App): number {
  let kb = 0;
  for (const pid of app.processes()) {
    kb += Number(/^Pss:\s+(\d+)/m.exec(readProc(`/proc/${pid}/smaps_rollup`) ?? "")?.[1] ?? 0);
  }
  return kb / 1024;
}

/** Seconds of processor. The kernel counts 100 ticks for each second. */
function cpuSeconds(app: App): number {
  let ticks = 0;
  for (const pid of app.processes()) {
    const stat = readProc(`/proc/${pid}/stat`);
    if (!stat) continue;
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    ticks += Number(fields[11]) + Number(fields[12]);
  }
  return ticks / 100;
}

// --- The pages, through the debugging protocol of Chromium

async function openPage(debugPort: number, match: string) {
  const deadline = Date.now() + 20_000;
  let address: string | undefined;
  while (!address) {
    if (Date.now() > deadline) throw new Error(`The page ${match} did not open`);
    const pages = await fetch(`http://127.0.0.1:${debugPort}/json`)
      .then((response) => response.json() as Promise<{ url: string; webSocketDebuggerUrl: string }[]>)
      .catch(() => []);
    address = pages.find(({ url }) => url.includes(match))?.webSocketDebuggerUrl;
    if (!address) await sleep(2);
  }
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  const waiting = new Map<number, (message: any) => void>();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data));
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  let last = 0;
  const evaluate = <T>(expression: string) =>
    new Promise<T>((done, fail) => {
      const id = ++last;
      const timer = setTimeout(() => fail(new Error("The page did not answer")), 30_000);
      waiting.set(id, ({ result, error }) => {
        clearTimeout(timer);
        const problem = error?.message ?? result.exceptionDetails?.exception?.description;
        if (problem) fail(new Error(problem));
        else done(result.result.value as T);
      });
      const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
      socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params }));
    });
  /** For a page that may still be loading: then its first context goes away. */
  async function runWhenLoaded<T>(expression: string): Promise<T> {
    for (;;) {
      try {
        return await evaluate<T>(expression);
      } catch (error) {
        if (!/context was destroyed|Inspected target navigated/.test(String(error))) throw error;
      }
    }
  }
  return { run: evaluate, runWhenLoaded, close: () => socket.close() };
}

type Page = Awaited<ReturnType<typeof openPage>>;

const click = (companion: Page) =>
  companion.run<number>("(() => { const at = Date.now(); void window.tamarindo.click(); return at; })()");

/** Opens the panel and waits until the user can see it with its data. */
async function openPanel(app: App, companion: Page) {
  const clickedAt = await click(companion);
  const page = await openPage(app.debugPort, "panel.html");
  // The window starts with 340 px, and gets the height of its content when it is shown.
  const shownAt = await page.runWhenLoaded<number>(`new Promise((done) => {
    const check = () => innerHeight !== 340 && document.querySelector("main:not([hidden])")
      ? requestAnimationFrame(() => requestAnimationFrame(() => done(Date.now())))
      : setTimeout(check, 2);
    check();
  })`);
  return { page, ms: shownAt - clickedAt };
}

async function closePanel(companion: Page, page: Page): Promise<void> {
  page.close();
  await click(companion);
}

/**
 * From an action in the page to the first paint after a part of it changes. An
 * empty list has no items, but its message is written again.
 */
const timeChange = (
  page: Page,
  part: string,
  act: string,
  options: object = { attributes: true, childList: true, subtree: true },
) =>
  page.run<number>(`new Promise((done) => {
    const part = document.querySelector(${JSON.stringify(part)});
    const observer = new MutationObserver(() => {
      observer.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - start)));
    });
    observer.observe(part, ${JSON.stringify(options)});
    const start = performance.now();
    ${act};
  })`);

/** A view is only shown when its data is drawn. */
const timeView = (page: Page, name: string) =>
  timeChange(page, `#view-${name}`, `document.querySelector("#open-${name}").click()`, {
    attributeFilter: ["hidden"],
  });

// --- What is measured

async function measureRest(app: App) {
  // The start itself is not rest.
  await sleep(quick ? 3000 : 20_000);
  const before = cpuSeconds(app);
  const startedAt = Date.now();
  await sleep(REST_MS);
  const cpuPercent = ((cpuSeconds(app) - before) / ((Date.now() - startedAt) / 1000)) * 100;
  return { cpuPercent, restMb: memoryMb(app) };
}

async function measureUse(app: App) {
  const companion = await openPage(app.debugPort, "app/?");
  const panelMs: number[] = [];
  const views = { history: [] as number[], tasks: [] as number[], notes: [] as number[] };
  for (let i = 0; i < SAMPLES; i++) {
    const { page, ms } = await openPanel(app, companion);
    panelMs.push(ms);
    await sleep(200);
    // Each time in a new panel, so nothing is drawn from before.
    for (const name of ["history", "tasks", "notes"] as const) {
      views[name].push(await timeView(page, name));
      await page.run(`document.querySelector("#${name}-back").click()`);
      await sleep(100);
    }
    await closePanel(companion, page);
    await sleep(300);
  }

  const { page } = await openPanel(app, companion);
  await sleep(3000);
  const panelMb = memoryMb(app);
  await timeView(page, "notes");
  const search = async (text: string) => {
    const times = [];
    for (let i = 0; i < SAMPLES; i++) {
      const total = await timeChange(
        page,
        "#view-notes .full-box",
        `const field = document.querySelector("#search-all");
         field.value = ${JSON.stringify(text)};
         field.dispatchEvent(new Event("input"))`,
      );
      times.push(total - TYPING_PAUSE_MS);
      await sleep(100);
    }
    return times;
  };
  const commonMs = await search(COMMON);
  const rareMs = await search(RARE);
  await closePanel(companion, page);

  const csvMs = [];
  for (let i = 0; i < SAMPLES; i++) csvMs.push(await timeCsv(app));
  const memory = await measureCycles(app, companion);
  companion.close();
  return {
    panelMs,
    panelMb,
    views,
    commonMs,
    rareMs,
    csvMs,
    memory,
    api: await sendApi(app),
    mcp: await sendMcp(app),
  };
}

async function measureCycles(app: App, companion: Page): Promise<number[]> {
  const memory = [memoryMb(app)];
  for (let cycle = 1; cycle <= CYCLES; cycle++) {
    const { page } = await openPanel(app, companion);
    await closePanel(companion, page);
    await sleep(50);
    if (cycle % (CYCLES / 10) > 0) continue;
    // The process of the closed panel needs a moment to end.
    await sleep(1500);
    memory.push(memoryMb(app));
  }
  return memory;
}

/** Everything but the question about the folder. */
async function timeCsv(app: App): Promise<number> {
  const today = new Date().toLocaleDateString("en-CA");
  const headers = { authorization: `Bearer ${app.token("token")}` };
  const start = performance.now();
  const response = await fetch(`${app.url}/history?from=${addDays(today, -730)}&to=${today}`, {
    headers,
  });
  const { data } = (await response.json()) as { data: History };
  const csv = historyToCsv(data, messagesFor("es").csv);
  writeFileSync(join(root, "history.csv"), csv ?? "");
  return performance.now() - start;
}

async function sendApi(app: App): Promise<number[]> {
  const headers = {
    authorization: `Bearer ${app.token("token")}`,
    "content-type": "application/json",
  };
  const kinds = [
    () => fetch(`${app.url}/state`, { headers }),
    () => fetch(`${app.url}/history/week`, { headers }),
    () => fetch(`${app.url}/tasks?status=pending`, { headers }),
    () => fetch(`${app.url}/notes?status=pending&q=${RARE}`, { headers }),
    () => fetch(`${app.url}/notes`, { method: "POST", headers, body: `{"content":"Medida"}` }),
  ];
  return timeRequests(kinds);
}

async function sendMcp(app: App): Promise<number[]> {
  const headers = {
    authorization: `Bearer ${app.token("mcp-token")}`,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": "2025-06-18",
  };
  const call = (name: string, args: object) => () =>
    fetch(`${app.url}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
  return timeRequests([
    call("current_state", {}),
    call("day_summary", {}),
    call("search_notes", { query: RARE }),
    call("create_note", { content: "Medida" }),
  ]);
}

/** One after another, taking turns between the kinds. */
async function timeRequests(kinds: (() => Promise<Response>)[]): Promise<number[]> {
  const times = [];
  for (let i = 0; i < REQUESTS; i++) {
    const start = performance.now();
    const response = await kinds[i % kinds.length]!();
    const text = await response.text();
    times.push(performance.now() - start);
    if (!response.ok || /"error"|"isError":true/.test(text)) {
      throw new Error(`Request ${i} failed with ${response.status}`);
    }
  }
  return times;
}

// --- The table

type Results = Awaited<ReturnType<typeof measureRest>> &
  Awaited<ReturnType<typeof measureUse>> & { starts: number[] };

function report(empty: Results, large: Results): void {
  const p = (values: number[], percent: number) =>
    values.toSorted((a, b) => a - b)[Math.ceil((percent / 100) * values.length) - 1]!;
  const ms = (value: number) => `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
  const times = (values: number[]) => `${ms(p(values, 50))} (${ms(Math.max(...values))})`;
  const both = (values: number[]) => `${ms(p(values, 50))} / ${ms(p(values, 95))}`;
  const mb = (value: number) => `${Math.round(value)} MB`;
  const rows: [string, (results: Results) => string][] = [
    ["Abrir la app", ({ starts }) => times(starts)],
    ["Abrir el panel", ({ panelMs }) => times(panelMs)],
    [`Buscar en las notas, casi todas coinciden`, ({ commonMs }) => times(commonMs)],
    ["Buscar en las notas, pocas coinciden", ({ rareMs }) => times(rareMs)],
    ["Abrir la lista de notas", ({ views }) => times(views.notes)],
    ["Abrir la lista de tareas", ({ views }) => times(views.tasks)],
    ["Historial de la semana", ({ views }) => times(views.history)],
    ["CSV de dos años", ({ csvMs }) => times(csvMs)],
    [`CPU en reposo, ${REST_MS / 1000} s`, ({ cpuPercent }) => `${cpuPercent.toFixed(2)} %`],
    ["Memoria en reposo", ({ restMb }) => mb(restMb)],
    ["Memoria con el panel abierto", ({ panelMb }) => mb(panelMb)],
    [`API, ${REQUESTS} peticiones, p50 / p95`, ({ api }) => both(api)],
    [`MCP, ${REQUESTS} peticiones, p50 / p95`, ({ mcp }) => both(mcp)],
  ];
  const [cpu] = cpus();
  const electron = JSON.parse(readFileSync("node_modules/electron/package.json", "utf8")).version;
  console.log(`${cpu?.model.trim()}, ${cpus().length} hilos, ${Math.round(totalmem() / 1024 ** 3)} GB,`);
  console.log(`Linux ${release()}, Electron ${electron}, ${new Date().toLocaleDateString("en-CA")}\n`);
  console.log("| Medida | Base vacía | Base grande |\n| --- | --- | --- |");
  for (const [name, read] of rows) console.log(`| ${name} | ${read(empty)} | ${read(large)} |`);
  console.log(`\nMemoria al abrir y cerrar el panel ${CYCLES} veces, cada ${CYCLES / 10}:`);
  console.log(`vacía:  ${empty.memory.map(mb).join(", ")}`);
  console.log(`grande: ${large.memory.map(mb).join(", ")}`);
  console.log(`\nLa búsqueda no cuenta la pausa de ${TYPING_PAUSE_MS} ms al escribir.`);
}

function readTypingPause(): number {
  const source = readFileSync("src/desktop/page/notes-view.ts", "utf8");
  return Number(/SEARCH_DELAY_MS = (\d+)/.exec(source)![1]);
}

function log(text: string): void {
  console.error(`[${new Date().toLocaleTimeString()}] ${text}`);
}

try {
  await main();
} finally {
  for (const app of running) await app.stop();
  rmSync(root, { recursive: true, force: true });
}
