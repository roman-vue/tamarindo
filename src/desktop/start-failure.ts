export interface StartFailureOptions {
  app: { whenReady(): Promise<unknown>; quit(): void };
  /** Returns when the user closes the message. */
  showMessage(): void;
}

export async function closeAfterFailedStart(options: StartFailureOptions): Promise<void> {
  const { app, showMessage } = options;
  await app.whenReady();
  showMessage();
  // Not app.exit(): it does not wait for the processes of Chromium. In the AppImage
  // their files disappear with this process, and the one that is left crashes.
  app.quit();
}
