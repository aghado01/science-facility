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

export function requireDependency(specifier: string) {
  return requireFrom(resolveDependency(specifier));
}

export function importDependency(specifier: string) {
  return import(pathToFileURL(resolveDependency(specifier)).href);
}
