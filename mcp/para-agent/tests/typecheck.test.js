import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requireDependency, resolveDependency } from "../src/node-modules.ts";

import {
  isNormalizedRecordKind,
  isTerminalOutcome,
} from "../src/normalized-record.ts";

const TEST_ROOT = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(TEST_ROOT, "..");
const TSCONFIG = path.join(PACKAGE_ROOT, "tsconfig.json");

// Node resolves the require entry even for the SDK's dynamic imports. TypeScript
// doesn't consult NODE_PATH. Check the editor paths against the local install,
// or point the compiler at each actual system package (possibly different roots).
function selectedConfig(t) {
  const { paths } = JSON.parse(readFileSync(TSCONFIG, "utf8")).compilerOptions;
  const system = process.env.PARA_NODE_MODULES?.toLowerCase() === "system";
  for (const [name, [local]] of Object.entries(paths)) {
    const entry = resolveDependency(name);
    const types = realpathSync(entry.replace(/\.([cm]?)js$/, ".d.$1ts"));
    if (!system) {
      assert.equal(realpathSync(path.resolve(PACKAGE_ROOT, local)), types, `declarations drifted for ${name}`);
    }
    paths[name] = [types];
  }
  if (!system) return TSCONFIG;
  const root = mkdtempSync(path.join(tmpdir(), "para-ts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "tsconfig.json");
  writeFileSync(file, JSON.stringify({ extends: TSCONFIG, compilerOptions: { paths } }));
  return file;
}

test("TYPECHECK: tsc --noEmit passes with zero diagnostics", (t) => {
  const compiler = "typescript/package.json";
  const tsc = path.resolve(path.dirname(resolveDependency(compiler)), requireDependency(compiler).bin.tsc);
  const typeRoots = path.dirname(path.dirname(resolveDependency("@types/node/package.json")));
  const result = spawnSync(
    process.execPath,
    [tsc, "--noEmit", "--pretty", "false", "--typeRoots", typeRoots, "-p", selectedConfig(t)],
    {
      cwd: PACKAGE_ROOT,
      encoding: "utf8",
      windowsHide: true,
    },
  );
  assert.equal(result.error, undefined, `failed to spawn tsc: ${result.error?.message}`);
  assert.equal(
    result.status,
    0,
    `tsc --noEmit failed (exit ${result.status}):\n${result.stdout}\n${result.stderr}`,
  );
});

test("TYPECHECK: Node natively executes .ts boundary module", () => {
  assert.equal(isTerminalOutcome("completed"), true);
  assert.equal(isTerminalOutcome("unknown"), false);
  assert.equal(isNormalizedRecordKind("response"), true);
  assert.equal(isNormalizedRecordKind("arbitrary"), false);
});
