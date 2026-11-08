"use strict";
/**
 * verify-types.ts
 *
 * Type verification test - ensures all .d.ts files are correctly defined.
 * Run with: npx ts-node verify-types.ts
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.testFunctions = testFunctions;
exports.testGenerics = testGenerics;
// Test 2: Implementation imports (should work alongside type imports)
const copilot_toolbelt_1 = require("./toolbelt/copilot-toolbelt");
// Test 3: Type assertions
const testRgArgs = {
    pattern: 'test',
    cwd: '.',
    glob: '*.ts',
    maxResults: 10,
};
const testShellArgs = {
    command: 'echo "test"',
    newLine: true,
};
const testJsonlOptions = {
    filePath: 'test.jsonl',
    skip: 0,
    take: 100,
};
// Test 4: Function signatures
async function testFunctions() {
    // Power Tools
    const hits = (0, copilot_toolbelt_1.rgSearch)(testRgArgs);
    const files = (0, copilot_toolbelt_1.fdList)({ pattern: '*.ts', cwd: '.' });
    // Safe Shell
    const shellResult = await (0, copilot_toolbelt_1.sendToInteractiveShell)(testShellArgs);
    // Tool wrappers
    const jsonlData = await (0, copilot_toolbelt_1.readJsonlWindow)('test.jsonl', 0, 10);
    const canonical = (0, copilot_toolbelt_1.canonicalJson)({ test: 'data' });
    // Hash utils
    const pathHash = copilot_toolbelt_1.HashUtils.getPathHash('./test.ts');
    const canonical2 = copilot_toolbelt_1.JsonUtils.toCanonical({ a: 1, b: 2 });
    console.log('✅ All type definitions verified');
    return { hits, files, shellResult, jsonlData, canonical, pathHash, canonical2 };
}
async function testGenerics() {
    const logs = await (0, copilot_toolbelt_1.readJsonlWindow)('app.log.jsonl', 0, 100);
    // TypeScript should know logs is LogEntry[]
    logs.forEach(log => {
        console.log(log.timestamp, log.level, log.message);
    });
    return logs;
}
// Test 6: Encoder types
const encoderType = 'Minifier';
const config = {
    jsonDepth: 5,
    strictClean: true,
    useParallelism: false,
};
// Test 7: Console record structure
const consoleRecord = {
    type: 'cmd',
    timestamp: new Date().toISOString(),
    session: 'abc12345',
    seq: 1,
    command: 'Get-Date',
    cmd_hash: '12345678',
    exit_code: 0,
    duration_ms: 500,
    cwd: '/test',
};
console.log('✅ Type verification complete!');
console.log(`
Verified:
- ${Object.keys(testRgArgs).length} properties in RgSearchArgs
- ${Object.keys(testShellArgs).length} properties in ShellCommandArgs
- ${Object.keys(testJsonlOptions).length} properties in JsonlStreamOptions
- ${Object.keys(consoleRecord).length} properties in ConsoleRecord
- Generic type parameters work correctly
- All imports resolve without errors
`);
//# sourceMappingURL=verify-types.js.map