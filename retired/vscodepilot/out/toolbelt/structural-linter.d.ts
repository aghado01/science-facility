/**
 * structural-linter.ts
 *
 * TypeScript/JavaScript structural analysis for syntax validation
 * Detects unbalanced delimiters and unterminated strings
 */
export interface StructuralLintResult {
    filePath: string;
    balanced: boolean;
    message?: string;
    skipped?: boolean;
}
export interface LintTypeScriptOptions {
    filePaths?: string[];
}
/**Detect unbalanced braces, brackets, and parentheses in code
 * Handles template string interpolations (${}) correctly*/
export declare function detectUnbalancedBraces(code: string): {
    balanced: boolean;
    message?: string;
};
/**Lint TypeScript files for structural correctness
 *
 * Validates balanced delimiters and terminated strings.
 * Useful for pre-compilation validation and debugging generated code.
 *
 * @param options - Linting options with optional file paths
 * @returns Array of lint results for each file
 */
export declare function lintTypeScript(options?: LintTypeScriptOptions): Promise<StructuralLintResult[]>;
/**Format lint results for display with status indicators*/
export declare function formatLintResults(results: StructuralLintResult[]): string;
//# sourceMappingURL=structural-linter.d.ts.map