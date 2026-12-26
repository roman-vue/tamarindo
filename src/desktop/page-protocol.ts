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

// A fixed list, so no URL can reach any other file.
const FILES: Record<string, { path: string; type: string }> = {
  "/": { path: "src/desktop/page/index.html", type: "text/html; charset=utf-8" },
  "/style.css": { path: "src/desktop/page/style.css", type: "text/css; charset=utf-8" },
  "/page.js": { path: "dist/build/desktop/page/page.js", type: "text/javascript" },
  "/sprite-player.js": {
    path: "dist/build/desktop/page/sprite-player.js",
    type: "text/javascript",
  },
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
