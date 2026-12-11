import { fileURLToPath } from "node:url";
import { importDependency } from "../../src/node-modules.ts";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");
const launcher = fileURLToPath(new URL("../../scripts/para-agent.ps1", import.meta.url));

export async function connectLive(name, cwd, overrides = {}) {
  const client = new Client({ name, version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: "pwsh",
      args: ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", launcher],
      cwd,
      env: { ...process.env, PARA_WORKSPACE_ROOT: cwd, ...overrides },
    }));
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}
