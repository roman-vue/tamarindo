import { randomBytes } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface CsvSaverOptions {
  /** A folder and not a file: the dialog for a file may ask to replace it too. Null if cancelled. */
  chooseFolder(): Promise<string | null>;
  askReplace(name: string): Promise<boolean>;
}

/** Only for the user: it has their hours and tasks. */
const PRIVATE = 0o600;

/** Never replaces a file without asking. False when the user cancels. */
export function createCsvSaver({ chooseFolder, askReplace }: CsvSaverOptions) {
  return async (name: string, text: string): Promise<boolean> => {
    const folder = await chooseFolder();
    if (folder === null) return false;
    const path = join(folder, name);
    if (await createFile(path, text)) return true;
    if (!(await askReplace(name))) return false;

    // The old file stays complete until the new one is.
    const unfinished = join(folder, `.${randomBytes(6).toString("hex")}.tmp`);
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
