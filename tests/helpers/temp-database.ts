import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { onTestFinished } from "vitest";
import { openDatabase } from "../../src/db/database.ts";

export interface TempDatabase {
  db: DatabaseSync;
  path: string;
  /** Closes the connection and opens the same file again. */
  reopen(): DatabaseSync;
}

// A real file in the system temp folder, deleted when the test ends.
export function createTempDatabase(): TempDatabase {
  const folder = mkdtempSync(join(tmpdir(), "tamarindo-test-"));
  const path = join(folder, "test.db");
  let current = openDatabase(path);

  onTestFinished(() => {
    if (current.isOpen) current.close();
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    db: current,
    path,
    reopen() {
      current.close();
      current = openDatabase(path);
      return current;
    },
  };
}
