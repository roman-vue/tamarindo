import type { ZodType } from "zod";
import type { Result } from "./panel-contract.ts";

interface Frame {
  url: string;
}

export interface IpcEvent {
  sender: { id: number; mainFrame: Frame };
  senderFrame: Frame | null;
}

export interface Action {
  input: ZodType;
  run(input: any): unknown;
}

/** Keeps the type of the input next to the function that uses it. */
export function action<T>(input: ZodType<T>, run: (input: T) => unknown): Action {
  return { input, run };
}

export interface ActionsOptions {
  ipc: { handle(channel: string, listener: (event: any, ...args: any[]) => unknown): void };
  /** The only page that may use them. */
  page: { url: string; contentsId(): number | undefined };
  actions: Record<string, Action>;
  /** The text for the user. It must not quote the input. */
  describe(channel: string, error: unknown): string;
}

export function handleActions({ ipc, page, actions, describe }: ActionsOptions): void {
  for (const [channel, { input, run }] of Object.entries(actions)) {
    ipc.handle(channel, async (event: IpcEvent, ...args: unknown[]): Promise<Result<unknown>> => {
      if (!isFromPage(event, page.url, page.contentsId())) throw new Error("Not allowed");
      try {
        if (args.length > 1) throw new Error("Too many arguments");
        return { ok: true, data: (await run(input.parse(args[0]))) ?? null };
      } catch (error) {
        return { ok: false, error: describe(channel, error) };
      }
    });
  }
}

function isFromPage(event: IpcEvent, url: string, contentsId: number | undefined): boolean {
  const { sender, senderFrame } = event;
  return (
    contentsId !== undefined &&
    sender.id === contentsId &&
    // Null when the frame is already gone.
    senderFrame !== null &&
    senderFrame === sender.mainFrame &&
    senderFrame.url.split(/[?#]/)[0] === url
  );
}
