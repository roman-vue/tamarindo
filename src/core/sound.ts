import { ignoreChanges, type OnChange } from "./changes.ts";

export interface SoundRepository {
  /** Null until the user chooses. */
  read(): boolean | null;
  save(enabled: boolean): void;
}

export type SoundService = ReturnType<typeof createSoundService>;

/** If the app makes a sound when a focus or a break ends. */
export function createSoundService(
  repository: SoundRepository,
  onChange: OnChange = ignoreChanges,
) {
  return {
    isEnabled: () => repository.read() ?? true,

    choose(enabled: boolean): boolean {
      repository.save(enabled);
      onChange("sound");
      return enabled;
    },
  };
}
