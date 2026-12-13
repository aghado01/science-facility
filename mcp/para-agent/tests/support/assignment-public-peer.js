import { fileURLToPath } from "node:url";
import { importDependency } from "../../src/node-modules.ts";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");

export async function connectPublic(t, root, mode = "normal") {
  const fixture = fileURLToPath(new URL("./assignment-public-server.js", import.meta.url));
  const client = new Client({ name: "public-assignment-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath, args: [fixture, root, mode], env: { ...process.env }, stderr: "pipe",
  });
  let diagnostics = "";
  transport.stderr.on("data", data => diagnostics += data);
  t.after(() => client.close());
  try {
    await client.connect(transport);
    return client;
  } catch (cause) {
    throw new Error(diagnostics || cause.message, { cause });
  }
}
