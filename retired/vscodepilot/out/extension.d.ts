import * as vscode from "vscode";
/**
 * VS Code Copilot Toolbelt Extension
 *
 * Registers custom chat tools for:
 * - Safe Shell: Terminal command execution
 * - JSO Blackbelt: JSONL/JSON processing
 * - Power Tools: Code search utilities
 * - PS-Linter: PowerShell static analysis
 * - Parallel Tools: Async parallel PowerShell jobs with supervisor
 *
 * Note: Structural validation runs during compile-time via npm run validate
 */
export declare function activate(context: vscode.ExtensionContext): Promise<void>;
export declare function deactivate(): void;
//# sourceMappingURL=extension.d.ts.map