import { runBridge } from "./bridge.ts";

// Only this computer: the token must never go anywhere else.
const LOCAL_MCP = /^http:\/\/127\.0\.0\.1:\d{1,5}\/mcp$/;

const [url, tokenFile, ...rest] = process.argv.slice(2);
if (!url || !tokenFile || rest.length > 0 || !LOCAL_MCP.test(url)) {
  // Without the arguments: they may have something private.
  process.stderr.write("Usage: bridge http://127.0.0.1:<port>/mcp <path of the token file>\n");
  process.exitCode = 1;
} else {
  await runBridge({ url, tokenFile, input: process.stdin, output: process.stdout });
}
