/**
 * verify-types.ts
 *
 * Type verification test - ensures all .d.ts files are correctly defined.
 * Run with: npx ts-node verify-types.ts
 */

// Test 1: Main export types
import type {
  ConsoleRecord,
  EncoderType,
  JsonlStreamOptions,
  JsoProcessorConfig,
  // Power Tools
  RgHit,
  RgSearchArgs,
  // Safe Shell
  ShellCommandArgs,
} from "../../../src/toolbelt/copilot-toolbelt";

// Test 2: Implementation imports (should work alongside type imports)
import {
  canonicalJson,
  fdList,
  HashUtils,
  JsonUtils,
  readJsonlWindow,
  rgSearch,
  sendToInteractiveShell,
} from "../../../src/toolbelt/copilot-toolbelt";

// Test 3: Type assertions
const testRgArgs: RgSearchArgs = {
  pattern: "test",
  cwd: ".",
  glob: "*.ts",
  maxResults: 10,
};

const testShellArgs: ShellCommandArgs = {
  command: 'echo "test"',
  newLine: true,
};

const testJsonlOptions: JsonlStreamOptions = {
  filePath: "test.jsonl",
  skip: 0,
  take: 100,
};

// Test 4: Function signatures
async function testFunctions() {
  // Power Tools
  const hits: RgHit[] = rgSearch(testRgArgs);
  const files: string[] = fdList({ pattern: "*.ts", cwd: "." });

  // Safe Shell
  const shellResult = await sendToInteractiveShell(testShellArgs);

  // Tool wrappers
  const jsonlData = await readJsonlWindow("test.jsonl", 0, 10);
  const canonical = canonicalJson({ test: "data" });

  // Hash utils
  const pathHash = HashUtils.getPathHash("./test.ts");
  const canonical2 = JsonUtils.toCanonical({ a: 1, b: 2 });

  console.log("✅ All type definitions verified");
  return {
    hits,
    files,
    shellResult,
    jsonlData,
    canonical,
    pathHash,
    canonical2,
  };
}

// Test 5: Generic type parameters
interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
}

async function testGenerics() {
  const logs = await readJsonlWindow<LogEntry>("app.log.jsonl", 0, 100);

  // TypeScript should know logs is LogEntry[]
  logs.forEach((log) => {
    console.log(log.timestamp, log.level, log.message);
  });

  return logs;
}

// Test 6: Encoder types
const encoderType: EncoderType = "Minifier";
const config: JsoProcessorConfig = {
  jsonDepth: 5,
  strictClean: true,
  useParallelism: false,
};

// Test 7: Console record structure
const consoleRecord: ConsoleRecord = {
  type: "cmd",
  timestamp: new Date().toISOString(),
  session: "abc12345",
  seq: 1,
  command: "Get-Date",
  cmd_hash: "12345678",
  exit_code: 0,
  duration_ms: 500,
  cwd: "/test",
};

console.log("✅ Type verification complete!");
console.log(`
Verified:
- ${Object.keys(testRgArgs).length} properties in RgSearchArgs
- ${Object.keys(testShellArgs).length} properties in ShellCommandArgs
- ${Object.keys(testJsonlOptions).length} properties in JsonlStreamOptions
- ${Object.keys(consoleRecord).length} properties in ConsoleRecord
- Generic type parameters work correctly
- All imports resolve without errors
`);

export { testFunctions, testGenerics };
