/**
 * verify-types.ts
 *
 * Type verification test - ensures all .d.ts files are correctly defined.
 * Run with: npx ts-node verify-types.ts
 */
import type { RgHit } from './toolbelt/copilot-toolbelt';
declare function testFunctions(): Promise<{
    hits: RgHit[];
    files: string[];
    shellResult: import("./toolbelt/safe-shell").ShellCommandResult;
    jsonlData: any[];
    canonical: string;
    pathHash: string;
    canonical2: string;
}>;
interface LogEntry {
    timestamp: string;
    level: string;
    message: string;
}
declare function testGenerics(): Promise<LogEntry[]>;
export { testFunctions, testGenerics };
//# sourceMappingURL=verify-types.d.ts.map