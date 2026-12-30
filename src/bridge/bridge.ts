import { readFile } from "node:fs/promises";
import { request, type ClientRequest, type IncomingMessage } from "node:http";
import type { Readable, Writable } from "node:stream";
import { answerOffline } from "./offline.ts";

const PROTOCOL_VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const ANSWER_TIMEOUT_MS = 15_000;
// The AI programs wait little for a connection, and it works without Tamarindo.
const CONNECT_TIMEOUT_MS = 3_000;
const CONNECT_METHODS = ["initialize", "server/discover", "tools/list"];
const TOKEN_FORMAT = /^[\w-]{43}$/;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;

const CLOSED = "Tamarindo is closed. Open it and try again.";
const BAD_TOKEN =
  "Tamarindo did not accept the token of this connection. Connect this AI again from the settings of Tamarindo.";
// Trying again without looking could save a note twice.
const NO_ANSWER =
  "Tamarindo did not answer. Check that it is open. The action may be done already, so look before you try again.";

type Id = string | number;

interface Message {
  jsonrpc: "2.0";
  id?: Id | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: unknown;
}

export interface BridgeOptions {
  url: string;
  tokenFile: string;
  input: Readable;
  output: Writable;
  answerTimeoutMs?: number;
}

/** An error whose text is safe for the AI: never the token, never a note. */
class BridgeError extends Error {}

/**
 * Passes MCP messages between stdio and the server of Tamarindo. It ends when the
 * AI program closes the input. While Tamarindo is closed it answers by itself, and
 * it tries again with each message, so it works as soon as Tamarindo opens.
 */
export async function runBridge(options: BridgeOptions): Promise<void> {
  const { url, tokenFile, input, output, answerTimeoutMs = ANSWER_TIMEOUT_MS } = options;
  const active = new Map<Id, AbortController>();
  const closing = new AbortController();
  let protocolVersion: string | undefined;
  /** The AI knows that the list may change, because the bridge accepted the connection. */
  let mayNotify = false;
  let gaveFixedList = false;

  const write = (message: Message) => {
    if (!closing.signal.aborted) output.write(`${JSON.stringify(message)}\n`);
  };
  const writeError = (id: Id | null, code: number, message: string) =>
    write({ jsonrpc: "2.0", id, error: { code, message } });

  async function handle(line: string): Promise<void> {
    let message: Message;
    try {
      message = JSON.parse(line) as Message;
    } catch {
      return writeError(null, PARSE_ERROR, "The message is not valid JSON");
    }
    if (message === null || typeof message !== "object" || Array.isArray(message)) {
      return writeError(null, INVALID_REQUEST, "Each line must be one JSON-RPC message");
    }

    const { id, method } = message;
    if (method === "notifications/cancelled") {
      // In HTTP, a request is cancelled by closing it.
      active.get(message.params?.["requestId"] as Id)?.abort();
      return;
    }
    const isRequest = method !== undefined && id !== undefined && id !== null;
    const cancel = new AbortController();
    if (isRequest) active.set(id, cancel);

    let answered = false;
    try {
      const response = await post(message, AbortSignal.any([closing.signal, cancel.signal]));
      for await (const received of readMessages(response)) {
        if (!isRequest) continue;
        const isAnswer = "result" in received || "error" in received;
        if (!isAnswer) {
          write(received);
          continue;
        }
        if (method === "initialize") {
          rememberVersion(received);
          mayNotify = false;
        }
        // Some errors come without the id, and then the AI would wait forever.
        write({ ...received, id });
        answered = true;
        if (gaveFixedList && mayNotify && method !== "tools/list") {
          write({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
        }
        gaveFixedList = false;
      }
      if (isRequest && !answered) throw new BridgeError(NO_ANSWER);
    } catch (error) {
      // A notification has no answer, not even an error.
      if (!isRequest || answered || cancel.signal.aborted) return;
      const reason = error instanceof BridgeError ? error.message : NO_ANSWER;
      const modern = modernVersion(message) !== undefined;
      const answer: Message = {
        jsonrpc: "2.0",
        id,
        ...answerOffline({ method, params: message.params, modern }, reason),
      };
      if (method === "initialize") {
        rememberVersion(answer);
        mayNotify = true;
      }
      if (method === "tools/list") gaveFixedList = true;
      write(answer);
    } finally {
      if (isRequest && active.get(id) === cancel) active.delete(id);
    }
  }

  function rememberVersion({ result }: Message): void {
    const version = result?.["protocolVersion"];
    if (typeof version === "string") protocolVersion = version;
  }

  async function post(message: Message, signal: AbortSignal): Promise<IncomingMessage> {
    const token = await readToken(tokenFile);
    const body = JSON.stringify(message);
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const req: ClientRequest = request(url, {
        method: "POST",
        signal,
        // A kept connection would fail once after Tamarindo closes and opens.
        agent: false,
        headers: {
          ...protocolHeaders(message, protocolVersion),
          authorization: `Bearer ${token}`,
          accept: "application/json, text/event-stream",
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      });
      const limit = CONNECT_METHODS.includes(message.method ?? "")
        ? Math.min(CONNECT_TIMEOUT_MS, answerTimeoutMs)
        : answerTimeoutMs;
      const timer = setTimeout(() => req.destroy(new BridgeError(NO_ANSWER)), limit);
      req.once("close", () => clearTimeout(timer));
      req.once("response", (res) => {
        // Only the wait for the answer has a limit: a stream may stay open.
        clearTimeout(timer);
        resolve(res);
      });
      req.on("error", (error: NodeJS.ErrnoException) =>
        reject(error.code === "ECONNREFUSED" ? new BridgeError(CLOSED) : error),
      );
      req.end(body);
    });
    if (response.statusCode === 401) {
      response.destroy();
      throw new BridgeError(BAD_TOKEN);
    }
    return response;
  }

  // The AI program may end without closing the input first.
  output.on("error", () => input.destroy());
  input.setEncoding("utf8");
  let rest = "";
  try {
    // Not readline: it also ends a line at U+2028, which a note may have.
    for await (const chunk of input) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop()!;
      for (const line of lines) if (line.trim() !== "") void handle(line);
    }
  } catch {
    // The input broke, so nobody is there.
  }
  closing.abort();
}

/** Read each time: the file may appear after the bridge starts. */
async function readToken(path: string): Promise<string> {
  const token = await readFile(path, "utf8").then((text) => text.trim(), () => "");
  // Whatever else is in that file must not be sent.
  if (!TOKEN_FORMAT.test(token)) throw new BridgeError(BAD_TOKEN);
  return token;
}

/** In the newer protocol there is no handshake: each request says its version. */
function modernVersion(message: Message): string | undefined {
  const meta = message.params?.["_meta"] as Record<string, unknown> | undefined;
  const version = meta?.[PROTOCOL_VERSION_KEY];
  return typeof version === "string" ? version : undefined;
}

/** What the HTTP transport of MCP requires and stdio does not have. */
function protocolHeaders(message: Message, negotiated?: string): Record<string, string> {
  const version = modernVersion(message);
  if (version === undefined || message.method === undefined) {
    // The older protocol, which agrees on a version at the start.
    const known = negotiated !== undefined && message.method !== "initialize";
    return known ? { "mcp-protocol-version": negotiated } : {};
  }
  const name = message.method === "tools/call" ? message.params?.["name"] : undefined;
  return {
    "mcp-protocol-version": version,
    "mcp-method": message.method,
    ...(typeof name === "string" && { "mcp-name": encodeName(name) }),
  };
}

function encodeName(name: string): string {
  return /^[\w./-]+$/.test(name) ? name : `=?base64?${Buffer.from(name).toString("base64")}?=`;
}

async function* readMessages(response: IncomingMessage): AsyncGenerator<Message> {
  response.setEncoding("utf8");
  if (response.headers["content-type"]?.startsWith("text/event-stream")) {
    let rest = "";
    // Not readline: it would wait forever if Tamarindo closes in the middle.
    for await (const chunk of response) {
      const events = (rest + chunk).split(/\r?\n\r?\n/);
      rest = events.pop()!;
      for (const event of events) {
        const lines = event.split(/\r?\n/).filter((line) => line.startsWith("data:"));
        const text = lines.map((line) => line.slice(5)).join("\n");
        // An event may have no message in it.
        if (text.trim() !== "") yield JSON.parse(text) as Message;
      }
    }
    return;
  }

  let text = "";
  for await (const chunk of response) text += chunk;
  // The answer to a notification is empty.
  if (text === "") return;
  const message = parseMessage(text);
  if (!message) throw new BridgeError(`Tamarindo answered with HTTP ${response.statusCode}`);
  yield message;
}

/** Null for the errors of the API itself, which are not JSON-RPC. */
function parseMessage(text: string): Message | null {
  try {
    const message = JSON.parse(text) as Message | null;
    return message?.jsonrpc === "2.0" ? message : null;
  } catch {
    return null;
  }
}
