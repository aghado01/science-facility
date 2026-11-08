"use strict";
/**
 * ps-linter.ts
 *
 * PowerShell static analysis and linting via PSLinter.v2.psm1
 * Provides validation for Copilot-generated PowerShell and user scripts
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.lintPowerShell = lintPowerShell;
exports.formatLintResults = formatLintResults;
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
// ============================================================================
// Argument Builder
// ============================================================================
/**
 * Builds PowerShell arguments for Invoke-PSLinter
 */
function buildPSLintArgs(args) {
    const psArgs = [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
    ];
    // Get module path (vendored in lib/powershell/)
    const modulePath = path.join(__dirname, "..", "lib", "powershell", "PSLinter.v2.psm1");
    // Build command string
    const cmdParts = [
        `Import-Module '${modulePath}' -Force;`,
        `Invoke-PSLinter`,
        `-Path '${args.path}'`,
    ];
    if (args.profile) {
        cmdParts.push(`-Profile ${args.profile}`);
    }
    if (args.recurse) {
        cmdParts.push("-Recurse");
    }
    if (args.fix) {
        cmdParts.push("-Fix");
    }
    if (args.severity && args.severity.length > 0) {
        const severityList = args.severity.map((s) => `'${s}'`).join(",");
        cmdParts.push(`-Severity @(${severityList})`);
    }
    // Add output as JSON for easier parsing
    cmdParts.push("| ConvertTo-Json -Depth 10");
    psArgs.push(cmdParts.join(" "));
    return psArgs;
}
// ============================================================================
// Output Parser
// ============================================================================
/**
 * Parses PSScriptAnalyzer DiagnosticRecord output
 */
function parsePSLintOutput(stdout) {
    if (!stdout || stdout.trim().length === 0) {
        return [];
    }
    try {
        const rawOutput = JSON.parse(stdout);
        // Handle both single object and array responses
        const records = Array.isArray(rawOutput) ? rawOutput : [rawOutput];
        return records.map((record) => ({
            ruleName: record.RuleName || "Unknown",
            severity: record.Severity || "Warning",
            scriptName: record.ScriptName || record.ScriptPath || "",
            line: record.Line || record.Extent?.StartLineNumber || 0,
            column: record.Column || record.Extent?.StartColumnNumber || 0,
            message: record.Message || "",
            extent: record.Extent?.Text || undefined,
        }));
    }
    catch (parseError) {
        // If JSON parsing fails, try to extract diagnostics from text output
        console.error("Failed to parse PSLinter output as JSON:", parseError);
        // Return empty array if parsing fails completely
        return [];
    }
}
// ============================================================================
// Main Function
// ============================================================================
/**
 * Lint PowerShell scripts using PSLinter.v2
 *
 * @param args Linting configuration
 * @returns Array of diagnostic results
 * @throws Error if linting process fails
 */
function lintPowerShell(args) {
    const psArgs = buildPSLintArgs(args);
    const result = (0, child_process_1.spawnSync)("pwsh", psArgs, {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024, // 10MB buffer for large results
    });
    if (result.error) {
        throw new Error(`Failed to spawn PowerShell: ${result.error.message}`);
    }
    if (result.status !== 0) {
        // Non-zero exit could mean lint issues found or actual error
        // Check stderr for actual errors
        if (result.stderr && result.stderr.trim().length > 0) {
            throw new Error(`PSLinter error: ${result.stderr}`);
        }
    }
    return parsePSLintOutput(result.stdout);
}
// ============================================================================
// Output Formatter
// ============================================================================
/**
 * Format lint results for display in VS Code chat
 */
function formatLintResults(results) {
    if (results.length === 0) {
        return "✅ No linting issues found!";
    }
    // Group by severity
    const errors = results.filter((r) => r.severity === "Error");
    const warnings = results.filter((r) => r.severity === "Warning");
    const info = results.filter((r) => r.severity === "Information" || r.severity === "ParseError");
    let output = `🔍 Found ${results.length} issue${results.length > 1 ? "s" : ""}:\n\n`;
    // Format errors
    if (errors.length > 0) {
        output += `**❌ Errors (${errors.length}):**\n`;
        errors.forEach((e) => {
            output += `- Line ${e.line}:${e.column} [${e.ruleName}] ${e.message}\n`;
            if (e.extent) {
                output += `  \`${e.extent.trim()}\`\n`;
            }
        });
        output += "\n";
    }
    // Format warnings
    if (warnings.length > 0) {
        output += `**⚠️  Warnings (${warnings.length}):**\n`;
        warnings.forEach((w) => {
            output += `- Line ${w.line}:${w.column} [${w.ruleName}] ${w.message}\n`;
        });
        output += "\n";
    }
    // Format info
    if (info.length > 0) {
        output += `**ℹ️  Information (${info.length}):**\n`;
        info.forEach((i) => {
            output += `- Line ${i.line}:${i.column} [${i.ruleName}] ${i.message}\n`;
        });
    }
    return output.trim();
}
//# sourceMappingURL=ps-linter.js.map