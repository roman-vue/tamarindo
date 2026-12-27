import { randomBytes } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

export interface CsvSaverOptions {
  /** Null when the user cancels. */
  choosePath(name: string): Promise<string | null>;
  askReplace(name: string): Promise<boolean>;
}

/** Only for the user: it has their hours and tasks. */
const PRIVATE = 0o600;

/** Never replaces a file without asking. False when the user cancels. */
export function createCsvSaver({ choosePath, askReplace }: CsvSaverOptions) {
  return async (name: string, text: string): Promise<boolean> => {
    const chosen = await choosePath(name);
    if (chosen === null) return false;
    const path = extname(chosen) === "" ? `${chosen}.csv` : chosen;
    // The file itself decides, not the dialog: some do not ask, and the name may have changed.
    if (await createFile(path, text)) return true;
    if (!(await askReplace(basename(path)))) return false;

    // The old file stays complete until the new one is.
    const unfinished = join(dirname(path), `.${randomBytes(6).toString("hex")}.tmp`);
    try {
      await writeFile(unfinished, text, { flag: "wx", mode: PRIVATE });
      await rename(unfinished, path);
    } catch (error) {
      await rm(unfinished, { force: true });
      throw error;
    }
    return true;
  };
}

/** False if there is already something with that name. */
async function createFile(path: string, text: string): Promise<boolean> {
  try {
    await writeFile(path, "", { flag: "wx", mode: PRIVATE });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  try {
    await writeFile(path, text);
  } catch (error) {
    // Half a file would look like a good one.
    await rm(path, { force: true });
    throw error;
  }
  return true;
}
