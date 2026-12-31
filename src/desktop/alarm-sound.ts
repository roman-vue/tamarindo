export interface AlarmSoundOptions {
  /** The choice of the user. */
  isEnabled(): Promise<boolean>;
  isQuitting(): boolean;
  play(): void;
  onError(error: unknown): void;
}

/** The sound of the end of a focus or a break, if the user wants it. */
export function createAlarmSound({ isEnabled, isQuitting, play, onError }: AlarmSoundOptions) {
  return async (): Promise<void> => {
    try {
      // The window may be gone after the answer.
      if ((await isEnabled()) && !isQuitting()) play();
    } catch (error) {
      if (!isQuitting()) onError(error);
    }
  };
}
