import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const mode = (process.env.PARA_NODE_MODULES || "local").toLowerCase();
if (mode !== "local" && mode !== "system") {
  throw new Error("PARA_NODE_MODULES must be 'local' or 'system'.");
}

const localModules = fileURLToPath(new URL("../deps/node_modules", import.meta.url));
if (mode === "local" && !existsSync(localModules)) {
  throw new Error(`Missing local dependencies in ${localModules}. Run brewery/node/restore-node.ps1 or set PARA_NODE_MODULES=system.`);
}
const localRoot = mode === "local" ? realpathSync(localModules) : undefined;
const requireFrom = createRequire(mode === "local" ? new URL("../deps/package.json", import.meta.url) : import.meta.url);

/** Resolve para-agent's direct imports with Node's package exports and require conditions. */
export function resolveDependency(specifier: string): string {
  let filename: string;
  try {
    filename = requireFrom.resolve(specifier);
  } catch (cause) {
    throw new Error(`Cannot resolve '${specifier}' with PARA_NODE_MODULES=${mode}.`, { cause });
  }
  if (localRoot) {
    // createRequire also searches ancestors and NODE_PATH. An incomplete local restore must fail.
    const relative = path.relative(localRoot, realpathSync(filename));
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      throw new Error(`Missing local dependency '${specifier}' in ${localModules}. Run brewery/node/restore-node.ps1.`);
    }
  }
  return filename;
}

// The launcher selects the package graph. Use the declarations of the same
// require-resolved entries for type checking, without static runtime imports.
interface RequiredModules {
  "zod": typeof import("zod");
  "ajv": typeof import("ajv").Ajv;
  "ajv/dist/2020.js": typeof import("ajv/dist/2020.js").Ajv2020;
  "ajv-formats": import("ajv-formats").FormatsPlugin;
}

interface ImportedModules {
  "@modelcontextprotocol/sdk/server/mcp.js": typeof import("@modelcontextprotocol/sdk/server/mcp.js");
  "@modelcontextprotocol/sdk/server/stdio.js": typeof import("@modelcontextprotocol/sdk/server/stdio.js");
  "@modelcontextprotocol/sdk/client/index.js": typeof import("@modelcontextprotocol/sdk/client/index.js");
  "@modelcontextprotocol/sdk/inMemory.js": typeof import("@modelcontextprotocol/sdk/inMemory.js");
}

export function requireDependency<K extends keyof RequiredModules>(specifier: K): RequiredModules[K];
export function requireDependency(specifier: string): unknown;
export function requireDependency(specifier: string): unknown {
  return requireFrom(resolveDependency(specifier));
}

export function importDependency<K extends keyof ImportedModules>(specifier: K): Promise<ImportedModules[K]>;
export function importDependency(specifier: string): Promise<unknown>;
export function importDependency(specifier: string): Promise<unknown> {
  return import(pathToFileURL(resolveDependency(specifier)).href);
}
