import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const PAGE_SCHEME = "tamarindo";
export const PAGE_URL = `${PAGE_SCHEME}://app/`;

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const pageFile = (name: string, type: string) => ({ path: `src/desktop/page/${name}`, type });
const scriptFile = (name: string) => ({
  path: `dist/build/desktop/page/${name}`,
  type: "text/javascript",
});
const HTML = "text/html; charset=utf-8";
const CSS = "text/css; charset=utf-8";

// A fixed list, so no URL can reach any other file.
const FILES: Record<string, { path: string; type: string }> = {
  "/": pageFile("index.html", HTML),
  "/style.css": pageFile("style.css", CSS),
  "/page.js": scriptFile("page.js"),
  "/paging.js": scriptFile("paging.js"),
  "/animator.js": scriptFile("animator.js"),
  "/sprite-player.js": scriptFile("sprite-player.js"),
  "/chime.js": scriptFile("chime.js"),
  "/drag.js": scriptFile("drag.js"),
  "/jump.js": scriptFile("jump.js"),
  "/panel.html": pageFile("panel.html", HTML),
  "/panel.css": pageFile("panel.css", CSS),
  "/panel.js": scriptFile("panel.js"),
  "/ai-text.js": scriptFile("ai-text.js"),
  "/ai-view.js": scriptFile("ai-view.js"),
  "/countdown.js": scriptFile("countdown.js"),
  "/format.js": scriptFile("format.js"),
  "/history-text.js": scriptFile("history-text.js"),
  "/history-view.js": scriptFile("history-view.js"),
  "/retention-view.js": scriptFile("retention-view.js"),
  "/notes-view.js": scriptFile("notes-view.js"),
  "/routine-text.js": scriptFile("routine-text.js"),
  "/routines-view.js": scriptFile("routines-view.js"),
  "/task-text.js": scriptFile("task-text.js"),
  "/tasks-view.js": scriptFile("tasks-view.js"),
  "/schedule-form.js": scriptFile("schedule-form.js"),
  "/workday-change.js": scriptFile("workday-change.js"),
  "/bubble.html": pageFile("bubble.html", HTML),
  "/bubble.css": pageFile("bubble.css", CSS),
  "/bubble.js": scriptFile("bubble.js"),
  "/assets/tamarindo.json": {
    path: "src/desktop/assets/tamarindo.json",
    type: "application/json",
  },
  "/assets/tamarindo.png": { path: "src/desktop/assets/tamarindo.png", type: "image/png" },
};

export function createPageHandler(appRoot: string) {
  return async (request: Request): Promise<Response> => {
    const { host, pathname } = new URL(request.url);
    const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined;
    if (host !== "app" || request.method !== "GET" || !file) {
      return new Response(null, { status: 404 });
    }
    return new Response(await readFile(join(appRoot, file.path)), {
      headers: {
        "content-type": file.type,
        "content-security-policy": CONTENT_SECURITY_POLICY,
        "x-content-type-options": "nosniff",
      },
    });
  };
}
