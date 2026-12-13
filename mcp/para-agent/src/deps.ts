import { importDependency, requireDependency } from "./node-modules.ts";

export const z = requireDependency("zod").z;
export const { McpServer } = await importDependency("@modelcontextprotocol/sdk/server/mcp.js");
export const { StdioServerTransport } = await importDependency("@modelcontextprotocol/sdk/server/stdio.js");
