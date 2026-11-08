"use strict";
/**
 * structural-linter.ts
 *
 * TypeScript/JavaScript structural analysis for syntax validation
 * Detects unbalanced delimiters and unterminated strings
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
exports.detectUnbalancedBraces = detectUnbalancedBraces;
exports.lintTypeScript = lintTypeScript;
exports.formatLintResults = formatLintResults;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
/*CORE ENGINE*/
/**Detect unbalanced braces, brackets, and parentheses in code
 * Handles template string interpolations (${}) correctly*/
function detectUnbalancedBraces(code) {
    let paren = 0;
    let brace = 0;
    let brack = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplateString = false;
    let templateBraceDepth = 0; // Track ${} depth in template strings
    let inBlockComment = false;
    let inLineComment = false;
    for (let i = 0; i < code.length; i++) {
        const ch = code[i];
        const prev = i > 0 ? code[i - 1] : "";
        const next = i < code.length - 1 ? code[i + 1] : "";
        // Skip escaped characters
        if (prev === "\\")
            continue;
        // Handle comments
        if (!inSingleQuote && !inDoubleQuote && !inTemplateString) {
            if (ch === "/" && next === "/") {
                inLineComment = true;
                i++; // skip next
                continue;
            }
            if (ch === "/" && next === "*") {
                inBlockComment = true;
                i++; // skip next
                continue;
            }
            if (inBlockComment && ch === "*" && next === "/") {
                inBlockComment = false;
                i++; // skip next
                continue;
            }
            if (inLineComment && ch === "\n") {
                inLineComment = false;
                continue;
            }
        }
        // Skip everything in comments
        if (inLineComment || inBlockComment)
            continue;
        // Handle template string interpolations ${...}
        if (inTemplateString) {
            if (ch === "$" && next === "{") {
                templateBraceDepth++;
                i++; // skip {
                continue;
            }
            if (templateBraceDepth > 0) {
                if (ch === "{")
                    templateBraceDepth++;
                if (ch === "}") {
                    templateBraceDepth--;
                    continue;
                }
                // Inside ${}, count normally but don't affect main counts
                continue;
            }
        }
        // Handle strings
        if (!inSingleQuote && !inDoubleQuote && !inTemplateString) {
            if (ch === '"') {
                inDoubleQuote = true;
                continue;
            }
            if (ch === "'") {
                inSingleQuote = true;
                continue;
            }
            if (ch === "`") {
                inTemplateString = true;
                continue;
            }
        }
        else {
            if (inDoubleQuote && ch === '"') {
                inDoubleQuote = false;
                continue;
            }
            if (inSingleQuote && ch === "'") {
                inSingleQuote = false;
                continue;
            }
            if (inTemplateString && ch === "`") {
                inTemplateString = false;
                templateBraceDepth = 0;
                continue;
            }
            // Inside string, skip delimiter counting
            continue;
        }
        // Count delimiters (only outside strings/comments)
        switch (ch) {
            case "(":
                paren++;
                break;
            case ")":
                paren--;
                break;
            case "{":
                brace++;
                break;
            case "}":
                brace--;
                break;
            case "[":
                brack++;
                break;
            case "]":
                brack--;
                break;
        }
    }
    const unbalanced = paren !== 0 || brace !== 0 || brack !== 0;
    const unterminatedString = inSingleQuote || inDoubleQuote || inTemplateString;
    if (unbalanced) {
        return {
            balanced: false,
            message: `Unbalanced delimiters: { ${brace} } ( ${paren} ) [ ${brack} ]`,
        };
    }
    if (unterminatedString) {
        return {
            balanced: false,
            message: "Unterminated string literal",
        };
    }
    return { balanced: true };
}
/*TOOL WRAPPER*/
/**Lint TypeScript files for structural correctness
 *
 * Validates balanced delimiters and terminated strings.
 * Useful for pre-compilation validation and debugging generated code.
 *
 * @param options - Linting options with optional file paths
 * @returns Array of lint results for each file
 */
async function lintTypeScript(options = {}) {
    // Default files to lint if none specified
    const defaultFiles = [
        "src/extension.ts",
        "src/toolbelt/copilot-toolbelt.ts",
        "src/toolbelt/jso-blackbelt.ts",
        "src/toolbelt/power-tools.ts",
        "src/toolbelt/safe-shell.ts",
        "src/toolbelt/ps-linter.ts",
        "src/toolbelt/structural-linter.ts",
    ];
    const filesToLint = options.filePaths || defaultFiles;
    const results = [];
    for (const file of filesToLint) {
        // Handle both absolute and relative paths
        const filePath = path.isAbsolute(file)
            ? file
            : path.join(process.cwd(), file);
        if (!fs.existsSync(filePath)) {
            results.push({
                filePath: file,
                balanced: true,
                skipped: true,
                message: "File not found",
            });
            continue;
        }
        try {
            const sourceCode = fs.readFileSync(filePath, "utf8");
            const result = detectUnbalancedBraces(sourceCode);
            results.push({
                filePath: file,
                balanced: result.balanced,
                message: result.message,
            });
        }
        catch (error) {
            results.push({
                filePath: file,
                balanced: false,
                message: `Error reading file: ${error.message}`,
            });
        }
    }
    return results;
}
/*FORMATTER*/
/**Format lint results for display with status indicators*/
function formatLintResults(results) {
    const hasErrors = results.some((r) => !r.balanced && !r.skipped);
    const summary = hasErrors
        ? "❌ Structural Lint FAILED"
        : "✅ Structural Lint PASSED";
    const details = results
        .map((r) => {
        if (r.skipped) {
            return `⏭️  Skipped: ${r.filePath} (${r.message})`;
        }
        else if (r.balanced) {
            return `✅ ${r.filePath}`;
        }
        else {
            return `❌ ${r.filePath}\n   ${r.message}`;
        }
    })
        .join("\n");
    return `🔍 Structural Lint Results\n\n${details}\n\n${summary}`;
}
//# sourceMappingURL=structural-linter.js.map