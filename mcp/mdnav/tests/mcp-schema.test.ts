import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { BatchReadSchema, ReadSchema } from "../src/types.ts";

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const serverEntry = join(packageRoot, "src", "index.ts");

interface ListedTool {
  name: string;
  inputSchema: Record<string, unknown>;
}

function listMcpTools(): Promise<ListedTool[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], {
      cwd: packageRoot,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      const lines = stdout.split("\n");
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as { id?: number; result?: { tools?: ListedTool[] } };
          if (msg.id === 2 && msg.result?.tools) {
            child.kill();
            resolve(msg.result.tools);
            return;
          }
        } catch {
          // Ignore non-JSON lines if any
        }
      }
    });

    child.on("error", reject);
    child.on("close", (code) => {
      reject(new Error(`MCP server exited before tools/list (code=${String(code)}): ${stderr}`));
    });

    const requests = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "mcp-schema-test", version: "1.0" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    ];

    for (const req of requests) {
      child.stdin.write(`${JSON.stringify(req)}\n`);
    }
    child.stdin.end();
  });
}

function findArrayItems(schema: unknown, path = ""): string[] {
  const hits: string[] = [];
  if (Array.isArray(schema)) {
    schema.forEach((entry, idx) => {
      hits.push(...findArrayItems(entry, `${path}[${String(idx)}]`));
    });
  } else if (schema && typeof schema === "object") {
    for (const [key, value] of Object.entries(schema)) {
      const nextPath = path ? `${path}.${key}` : key;
      if (key === "items" && Array.isArray(value)) {
        hits.push(nextPath);
      }
      hits.push(...findArrayItems(value, nextPath));
    }
  }
  return hits;
}

describe("MCP tool JSON schemas", () => {
  it("never emit array-valued items (draft-07 tuple syntax) across all registered tools", async () => {
    const tools = await listMcpTools();
    expect(tools.length).toBeGreaterThanOrEqual(13);

    for (const tool of tools) {
      const badPaths = findArrayItems(tool.inputSchema);
      expect(badPaths, `${tool.name} has array-valued items`).toEqual([]);
    }

    const readTool = tools.find((t) => t.name === "mdnav_read");
    expect(readTool).toBeDefined();
    const readProps = readTool?.inputSchema["properties"] as Record<string, unknown> | undefined;
    expect(readProps?.["span"]).toMatchObject({
      type: "array",
      items: { type: "number" },
      minItems: 2,
      maxItems: 2,
    });

    const batchTool = tools.find((t) => t.name === "mdnav_batch_read");
    expect(batchTool).toBeDefined();
    const batchProps = batchTool?.inputSchema["properties"] as
      Record<string, Record<string, unknown>> | undefined;
    const reqItems = batchProps?.["requests"]?.["items"] as
      Record<string, Record<string, unknown>> | undefined;
    expect(reqItems?.["properties"]?.["span"]).toMatchObject({
      type: "array",
      items: { type: "number" },
      minItems: 2,
      maxItems: 2,
    });
  });

  it("still enforces 2-element numeric spans at runtime", () => {
    expect(ReadSchema.safeParse({ docId: "D001", span: [0, 100] }).success).toBe(true);
    expect(ReadSchema.safeParse({ docId: "D001", span: [0] }).success).toBe(false);
    expect(ReadSchema.safeParse({ docId: "D001", span: [0, 100, 200] }).success).toBe(false);

    expect(
      BatchReadSchema.safeParse({ requests: [{ docId: "D001", span: [10, 20] }] }).success,
    ).toBe(true);
    expect(BatchReadSchema.safeParse({ requests: [{ docId: "D001", span: [10] }] }).success).toBe(
      false,
    );
  });
});
