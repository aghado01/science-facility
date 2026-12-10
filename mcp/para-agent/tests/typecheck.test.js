import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  isNormalizedRecordKind,
  isTerminalOutcome,
} from "../src/normalized-record.ts";

const TEST_ROOT = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(TEST_ROOT, "..");
const TSC_BIN = path.join(PACKAGE_ROOT, "deps", "node_modules", "typescript", "bin", "tsc");
const TSCONFIG = path.join(PACKAGE_ROOT, "tsconfig.json");

test("TYPECHECK: tsc --noEmit passes with zero diagnostics", () => {
  const result = spawnSync(
    process.execPath,
    [TSC_BIN, "--noEmit", "--pretty", "false", "-p", TSCONFIG],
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
