import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
