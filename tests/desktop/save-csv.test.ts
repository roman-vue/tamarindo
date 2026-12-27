import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createCsvSaver } from "../../src/desktop/save-csv.ts";
import { createTempFolder } from "../helpers/test-server.ts";

function setup({ replace = false, chosen = "." as string | null } = {}) {
  const folder = createTempFolder();
  const askReplace = vi.fn(async () => replace);
  const chooseFolder = vi.fn(async () => (chosen === null ? null : join(folder, chosen)));
  const save = createCsvSaver({ chooseFolder, askReplace });
  return {
    folder,
    askReplace,
    chooseFolder,
    save: () => save("hours.csv", "new"),
    read: () => readFileSync(join(folder, "hours.csv"), "utf8"),
  };
}

it("creates the file without asking, only for the user", async () => {
  const { folder, save, read, askReplace } = setup();
  expect(await save()).toBe(true);
  expect(read()).toBe("new");
  expect(askReplace).not.toHaveBeenCalled();
  if (process.platform !== "win32") {
    expect(statSync(join(folder, "hours.csv")).mode & 0o777).toBe(0o600);
  }
});

it("keeps the old file when the user says no", async () => {
  const { folder, save, read, askReplace } = setup();
  writeFileSync(join(folder, "hours.csv"), "old");
  expect(await save()).toBe(false);
  expect(askReplace).toHaveBeenCalledWith("hours.csv");
  expect(read()).toBe("old");
});

it("asks only once, replaces it after a yes and leaves nothing else", async () => {
  const { folder, save, read, askReplace, chooseFolder } = setup({ replace: true });
  writeFileSync(join(folder, "hours.csv"), "old");
  expect(await save()).toBe(true);
  expect(read()).toBe("new");
  expect(readdirSync(folder)).toEqual(["hours.csv"]);
  expect([chooseFolder.mock.calls.length, askReplace.mock.calls.length]).toEqual([1, 1]);
});

it("writes nothing when the user cancels", async () => {
  const { folder, save } = setup({ chosen: null });
  expect(await save()).toBe(false);
  expect(readdirSync(folder)).toEqual([]);
});

it("fails when the folder is gone, so the user knows", async () => {
  await expect(setup({ chosen: "missing" }).save()).rejects.toThrow("ENOENT");
});
