import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPageHandler } from "../../src/desktop/page-protocol.ts";
import { createTempFolder } from "../helpers/test-server.ts";

function setup() {
  const root = createTempFolder();
  for (const [path, text] of [
    ["src/desktop/page/index.html", "<html></html>"],
    ["package.json", "{}"],
  ] as const) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const handle = createPageHandler(root);
  return (url: string, method = "GET") => handle(new Request(url, { method }));
}

describe("page protocol", () => {
  it("serves the page with a strict CSP", async () => {
    const response = await setup()("tamarindo://app/?scale=2");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<html></html>");
    const policy = response.headers.get("content-security-policy");
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/unsafe|http|\*/);
  });

  it.each([
    "tamarindo://app/package.json",
    "tamarindo://app/../package.json",
    "tamarindo://app/%2e%2e/package.json",
    "tamarindo://app/constructor",
    "tamarindo://other/",
  ])("does not serve %s", async (url) => {
    expect((await setup()(url)).status).toBe(404);
  });

  it("only accepts GET", async () => {
    expect((await setup()("tamarindo://app/", "POST")).status).toBe(404);
  });
});

it.each(["index.html", "panel.html", "bubble.html"])("serves every file of %s", async (page) => {
  const folder = "src/desktop/page";
  const html = readFileSync(join(folder, page), "utf8");
  const links = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(([, link]) => link!);
  const scripts = links.filter((link) => link.endsWith(".js"));
  // Follows the imports, because the browser asks for each one.
  for (const script of scripts) {
    const source = readFileSync(join(folder, basename(script, ".js") + ".ts"), "utf8");
    for (const [, name] of source.matchAll(/^import \{[^}]*\} from "\.\/([\w-]+)\.ts"/gm)) {
      scripts.push(`/${name}.js`);
    }
  }

  const root = createTempFolder();
  const handle = createPageHandler(root);
  for (const link of new Set([...links, ...scripts])) {
    // A file that is on the list but missing fails to read. One that is not gives a 404.
    await expect(handle(new Request(`tamarindo://app${link}`))).rejects.toThrow("ENOENT");
  }
});

it("never writes HTML from a script", () => {
  for (const script of [
    "page.ts",
    "panel.ts",
    "bubble.ts",
    "schedule-form.ts",
    "notes-view.ts",
    "tasks-view.ts",
    "routines-view.ts",
    "history-view.ts",
    "retention-view.ts",
    "ai-view.ts",
  ]) {
    const source = readFileSync(join("src/desktop/page", script), "utf8");
    expect(source).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  }
});
