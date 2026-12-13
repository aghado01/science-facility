import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { importDependency } from "../../src/node-modules.ts";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");
const peer = fileURLToPath(new URL("./assignment-mcp.js", import.meta.url));

export async function connect(t, root, mode = "normal", ...hostArgs) {
  const client = new Client({ name: "admission-test", version: "1" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [peer, root, mode, ...hostArgs],
    env: { ...process.env }, stderr: "pipe" });
  let diagnostics = "";
  transport.stderr.on("data", data => diagnostics += data);
  t.after(async () => { await client.close(); });
  try {
    await client.connect(transport);
  } catch (error) {
    throw new Error(diagnostics || error.message, { cause: error });
  }
  return async (op, data = {}, signal) => {
    const answer = await client.callTool({ name: "exercise", arguments: { op, args: JSON.stringify(data) } },
      undefined, { timeout: 20000, signal });
    assert.ok(!answer.isError, answer.content[0]?.text);
    return JSON.parse(answer.content[0].text);
  };
}
