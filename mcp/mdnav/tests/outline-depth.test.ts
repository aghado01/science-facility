import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, describe, expect, it } from "vitest";

import { MdnavEngine } from "../src/engine.ts";
import { registerMdnavTools } from "../src/tools.ts";
import { OutlineSchema } from "../src/types.ts";

const SAMPLE_MD = [
  "# Top Level",
  "Top body.",
  "",
  "## Second Level",
  "Second body.",
  "",
  "### Third Level",
  "Third body.",
  "",
  "#### Fourth Level",
  "Fourth body.",
  "",
].join("\n");

const tempDirs: string[] = [];

function createSampleCorpus(): { corpusDir: string; workDir: string } {
  const baseDir = mkdtempSync(join(tmpdir(), "mdnav-outline-depth-"));
  tempDirs.push(baseDir);
  const corpusDir = join(baseDir, "corpus");
  const workDir = join(baseDir, "work");
  mkdirSync(corpusDir, { recursive: true });
  writeFileSync(join(corpusDir, "doc.md"), SAMPLE_MD, "utf8");
  return { corpusDir, workDir };
}

function firstTextContent(result: unknown): string {
  if (typeof result !== "object" || result === null || !("content" in result)) {
    throw new Error("Expected result object with content from tool call");
  }
  if (!Array.isArray(result.content)) {
    throw new Error("Expected array content from tool call");
  }
  const first: unknown = result.content[0];
  if (
    typeof first !== "object" ||
    first === null ||
    !("text" in first) ||
    typeof first.text !== "string"
  ) {
    throw new Error("Expected first content block to carry text");
  }
  return first.text;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("mdnav_outline default depth", () => {
  it("defaults OutlineSchema depth to 3 and allows explicit overrides", () => {
    expect(OutlineSchema.parse({ docId: "D001" }).depth).toBe(3);
    expect(OutlineSchema.parse({ docId: "D001", depth: 1 }).depth).toBe(1);
    expect(OutlineSchema.parse({ docId: "D001", depth: 6 }).depth).toBe(6);
  });

  it("defaults MdnavEngine.outline to depth 3 when depth is omitted", async () => {
    const { corpusDir, workDir } = createSampleCorpus();
    const engine = new MdnavEngine();
    await engine.discover([corpusDir], { workDir });

    const defaultUnits = await engine.outline("D001");
    expect(defaultUnits.map((u) => u.title)).toEqual(["Top Level", "Second Level", "Third Level"]);

    const depth1Units = await engine.outline("D001", { depth: 1 });
    expect(depth1Units.map((u) => u.title)).toEqual(["Top Level"]);

    const depth4Units = await engine.outline("D001", { depth: 4 });
    expect(depth4Units.map((u) => u.title)).toEqual([
      "Top Level",
      "Second Level",
      "Third Level",
      "Fourth Level",
    ]);
  });

  it("advertises and applies default depth 3 over MCP while accepting explicit depth", async () => {
    const { corpusDir, workDir } = createSampleCorpus();
    const server = new McpServer({ name: "mdnav-test", version: "0.0.0" });
    const engine = new MdnavEngine();
    registerMdnavTools(server, engine);

    const client = new Client({ name: "mdnav-test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const { tools } = await client.listTools();
      const outlineTool = tools.find((t) => t.name === "mdnav_outline");
      expect(outlineTool).toBeDefined();

      const depthSchema = outlineTool?.inputSchema.properties?.["depth"] as
        { default?: unknown } | undefined;
      expect(depthSchema?.default).toBe(3);

      await client.callTool({
        name: "mdnav_discover",
        arguments: { paths: [corpusDir], workDir },
      });

      const defaultOut = firstTextContent(
        await client.callTool({
          name: "mdnav_outline",
          arguments: { docId: "D001" },
        }),
      );
      expect(defaultOut).toContain("Top Level");
      expect(defaultOut).toContain("Second Level");
      expect(defaultOut).toContain("Third Level");
      expect(defaultOut).not.toContain("Fourth Level");

      const depth1Out = firstTextContent(
        await client.callTool({
          name: "mdnav_outline",
          arguments: { docId: "D001", depth: 1 },
        }),
      );
      expect(depth1Out).toContain("Top Level");
      expect(depth1Out).not.toContain("Second Level");

      const depth4Out = firstTextContent(
        await client.callTool({
          name: "mdnav_outline",
          arguments: { docId: "D001", depth: 4 },
        }),
      );
      expect(depth4Out).toContain("Fourth Level");
    } finally {
      await Promise.all([client.close(), server.close()]);
    }
  });
});
