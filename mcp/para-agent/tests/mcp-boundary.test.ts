import assert from "node:assert/strict";
import test from "node:test";
import type { infer as Infer } from "zod";
import { McpServer, z } from "../src/deps.ts";
import { importDependency, requireDependency } from "../src/node-modules.ts";

const readQuery = z.object({ op: z.literal("read"), id: z.string().min(1) }).strict();
const compareQuery = z.object({
  op: z.literal("compare"), earlier: z.string().min(1), later: z.string().min(1),
}).strict();
// A top-level union can be accepted by the SDK yet disappear from tools/list.
const inputSchema = z.object({ query: z.discriminatedUnion("op", [readQuery, compareQuery]) }).strict();
const outputSchema = z.object({ op: z.enum(["read", "compare"]), target: z.string() }).strict();
type ExpectedOutput = Infer<typeof outputSchema>;
type Checked<T> = 0 extends (1 & T) ? never : T;

test("MCP discovery, argument validation and structured replies agree across the SDK", async () => {
  const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await importDependency("@modelcontextprotocol/sdk/inMemory.js");
  const server = new McpServer({ name: "boundary-test-server", version: "1.0.0" });
  const client = new Client({ name: "boundary-test-client", version: "1.0.0" });
  const name = "boundary_query";
  let invocations = 0;
  let omitStructured = false;

  server.registerTool(name, { inputSchema, outputSchema }, async (args) => {
    // This assignment must also fail at compile time if SDK inference falls back to any.
    const query: Checked<typeof args.query> = args.query;
    invocations++;
    const structured: ExpectedOutput = query.op === "read"
      ? { op: "read", target: query.id }
      : { op: "compare", target: `${query.earlier}->${query.later}` };
    const content = [{ type: "text" as const, text: JSON.stringify(structured) }];
    return omitStructured ? { content } : { content, structuredContent: structured };
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    const tool = tools.find(item => item.name === name);
    assert.ok(tool?.outputSchema);
    // The SDK advertises draft-07. Validate the actual schemas a client receives.
    const Ajv = requireDependency("ajv");
    const ajv = new Ajv();
    const accepts = ajv.compile(tool.inputSchema);
    const validOutput = ajv.compile(tool.outputSchema);
    const call = (args: Record<string, unknown>) => client.callTool({ name, arguments: args });
    for (const args of [
      { query: { op: "read", id: "x1" }, extra: true },
      { query: { op: "read", id: "x1", extra: true } },
      { query: { op: "compare", earlier: "x1", later: "x2", extra: 1 } },
      { query: { op: "compare", earlier: "x1" } },
      { query: { op: "unknown", id: "x1" } },
      { query: { op: "read", id: "" } },
    ]) {
      assert.equal(accepts(args), false);
      assert.equal((await call(args)).isError, true);
    }
    assert.equal(invocations, 0);

    const read = { query: { op: "read", id: "x1" } };
    const compare = { query: { op: "compare", earlier: "x1", later: "x2" } };
    for (const [args, expected] of [
      [read, { op: "read", target: "x1" }],
      [compare, { op: "compare", target: "x1->x2" }],
    ] as const) {
      assert.equal(accepts(args), true);
      const result = await call(args);
      assert.notEqual(result.isError, true);
      assert.equal(validOutput(result.structuredContent), true);
      assert.deepEqual(result.structuredContent, expected);
      assert.deepEqual(result.content, [{ type: "text", text: JSON.stringify(expected) }]);
    }
    assert.equal(invocations, 2);
    omitStructured = true;
    assert.equal((await call(read)).isError, true);
    assert.equal(invocations, 3);
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});
