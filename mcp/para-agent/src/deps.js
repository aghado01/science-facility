import { importDependency, requireDependency } from "./node-modules.ts";

export const z = requireDependency("zod").z;
export const Ajv2020 = requireDependency("ajv/dist/2020.js");
export const addFormats = requireDependency("ajv-formats");
export const { McpServer } = await importDependency("@modelcontextprotocol/sdk/server/mcp.js");
export const { StdioServerTransport } = await importDependency("@modelcontextprotocol/sdk/server/stdio.js");
