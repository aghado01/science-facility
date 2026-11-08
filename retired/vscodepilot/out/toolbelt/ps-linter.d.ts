/**
 * ps-linter.ts
 *
 * PowerShell static analysis and linting via PSLinter.v2.psm1
 * Provides validation for Copilot-generated PowerShell and user scripts
 */
export interface PSLintArgs {
    /** Path to file or directory to lint */
    path: string;
    /** Linting profile to use */
    profile?: "Strict" | "Formatting" | "Repo" | "Gallery";
    /** Recurse into subdirectories (for directory paths) */
    recurse?: boolean;
    /** Apply auto-fixes where available */
    fix?: boolean;
    /** Filter results by severity */
    severity?: ("Error" | "Warning" | "Information" | "ParseError")[];
}
export interface PSLintResult {
    /** Name of the rule that triggered */
    ruleName: string;
    /** Severity level */
    severity: "Error" | "Warning" | "Information" | "ParseError";
    /** Script name or path */
    scriptName: string;
    /** Line number where issue occurs */
    line: number;
    /** Column number where issue occurs */
    column: number;
    /** Diagnostic message */
    message: string;
    /** Code extent (snippet of affected code) */
    extent?: string;
}
/**
 * Lint PowerShell scripts using PSLinter.v2
 *
 * @param args Linting configuration
 * @returns Array of diagnostic results
 * @throws Error if linting process fails
 */
export declare function lintPowerShell(args: PSLintArgs): PSLintResult[];
/**
 * Format lint results for display in VS Code chat
 */
export declare function formatLintResults(results: PSLintResult[]): string;
//# sourceMappingURL=ps-linter.d.ts.map