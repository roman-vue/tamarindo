import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createCsvSaver } from "../../src/desktop/save-csv.ts";
import { createTempFolder } from "../helpers/test-server.ts";

function setup({ replace = false, name = "hours.csv" as string | null } = {}) {
  const folder = createTempFolder();
  const askReplace = vi.fn(async () => replace);
  const save = createCsvSaver({
    choosePath: async () => (name === null ? null : join(folder, name)),
    askReplace,
  });
  return {
    folder,
    askReplace,
    save: () => save("suggested.csv", "new"),
    read: (file = "hours.csv") => readFileSync(join(folder, file), "utf8"),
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

it("replaces it after a yes, and leaves nothing else", async () => {
  const { folder, save, read } = setup({ replace: true });
  writeFileSync(join(folder, "hours.csv"), "old");
  expect(await save()).toBe(true);
  expect(read()).toBe("new");
  expect(readdirSync(folder)).toEqual(["hours.csv"]);
});

// The dialog asked about "hours", which did not exist.
it("also asks when only the added extension makes it an old file", async () => {
  const { folder, save, read, askReplace } = setup({ name: "hours" });
  writeFileSync(join(folder, "hours.csv"), "old");
  expect(await save()).toBe(false);
  expect(askReplace).toHaveBeenCalledWith("hours.csv");
  expect(read()).toBe("old");
});

it("writes nothing when the user cancels", async () => {
  const { folder, save } = setup({ name: null });
  expect(await save()).toBe(false);
  expect(readdirSync(folder)).toEqual([]);
});

it("fails when the folder is gone, so the user knows", async () => {
  await expect(setup({ name: "missing/hours.csv" }).save()).rejects.toThrow("ENOENT");
});
