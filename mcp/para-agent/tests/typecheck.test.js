import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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

test("TYPECHECK: tsc --noEmit passes with zero diagnostics", () => {
  const compiler = "typescript/package.json";
  const tsc = path.resolve(path.dirname(resolveDependency(compiler)), requireDependency(compiler).bin.tsc);
  const typeRoots = path.dirname(path.dirname(resolveDependency("@types/node/package.json")));
  const result = spawnSync(
    process.execPath,
    [tsc, "--noEmit", "--pretty", "false", "--typeRoots", typeRoots, "-p", TSCONFIG],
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
