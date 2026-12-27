import { ignoreChanges, type OnChange } from "./changes.ts";
import { ValidationError } from "./errors.ts";

/** Whole numbers only: anything else blurs the pixels. */
export const SCALES = [2, 3] as const;
export type Scale = (typeof SCALES)[number];
export const DEFAULT_SCALE: Scale = 2;

/** The size of Tamarindo on each monitor that has one. The key is the id of the monitor. */
export type CompanionSizes = Record<string, Scale>;

export interface CompanionRepository {
  readSizes(): CompanionSizes;
  saveSizes(sizes: CompanionSizes): void;
}

export type CompanionService = ReturnType<typeof createCompanionService>;

export function createCompanionService(
  repository: CompanionRepository,
  onChange: OnChange = ignoreChanges,
) {
  return {
    sizes: () => repository.readSizes(),

    setSize({ display, scale }: { display: string; scale: number }): CompanionSizes {
      if (!/^-?\d{1,20}$/.test(display)) throw new ValidationError("Unknown monitor id");
      const known = SCALES.find((candidate) => candidate === scale);
      if (!known) throw new ValidationError(`The scale must be one of ${SCALES.join(", ")}`);
      const sizes = { ...repository.readSizes(), [display]: known };
      repository.saveSizes(sizes);
      onChange("companion");
      return sizes;
    },
  };
}
