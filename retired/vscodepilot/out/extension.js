"use strict";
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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
// Import toolbelt functions
const copilot_toolbelt_1 = require("./toolbelt/copilot-toolbelt");
// Import parallel tools
const parallelTools = __importStar(require("./toolbelt/parallel-tools"));
// Import primer
const copilot_primer_1 = require("./toolbelt/copilot-primer");
// Import manual bridge test (development only)
const manual_bridge_test_1 = require("./manual-bridge-test");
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
async function activate(context) {
    console.log("🚀 Copilot Toolbelt extension is now active!");
    // ========================================================================
    // DEVELOPMENT - Manual Bridge Test Command
    // ========================================================================
    (0, manual_bridge_test_1.registerManualBridgeTest)(context);
    console.log("🧪 Manual bridge test command registered: vscodepilot-toolbelt.testSupervisorBridge");
    // ========================================================================
    // PARALLEL TOOLS - Initialize Supervisor
    // ========================================================================
    try {
        console.log("⚙️ Initializing parallel processing supervisor...");
        await parallelTools.initialize(context.extensionPath);
        console.log("✅ Supervisor initialized successfully");
    }
    catch (error) {
        console.error("❌ Failed to initialize supervisor:", error);
        vscode.window.showErrorMessage(`Failed to initialize parallel processing: ${error}`);
    }
    // Register cleanup on deactivation
    context.subscriptions.push({
        dispose: async () => {
            console.log("🛑 Shutting down parallel tools...");
            await parallelTools.shutdown();
        },
    });
    // ========================================================================
    // PRIMER - Copilot Tool Awareness
    // ========================================================================
    (0, copilot_primer_1.registerPrimer)(context);
    // ========================================================================
    // SAFE SHELL TOOLS - Terminal Command Execution
    // ========================================================================
    const sendToShellTool = vscode.lm.registerTool("sendToInteractiveShell", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const result = await (0, copilot_toolbelt_1.sendToInteractiveShell)(args);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`✅ ${result.message ?? "Command dispatched to interactive shell"}\n` + (result.sessionId ? `Session: ${result.sessionId}` : "")),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(sendToShellTool);
    // ========================================================================
    // JSO BLACKBELT TOOLS - JSONL/JSON Processing
    // ========================================================================
    const readJsonlTool = vscode.lm.registerTool("readJsonlWindow", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const records = await (0, copilot_toolbelt_1.readJsonlWindow)(args.filePath, args.skip, args.take);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`📄 Read ${records.length} records from JSONL\n\n\`\`\`json\n${JSON.stringify(records, null, 2)}\n\`\`\``),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error reading JSONL: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(readJsonlTool);
    // ========================================================================
    // POWER TOOLS - Code Search (Advanced)
    // ========================================================================
    const rgAdvancedSearchTool = vscode.lm.registerTool("rgAdvancedSearch", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const hits = (0, copilot_toolbelt_1.rgAdvancedSearch)(args);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`🔍 Found ${hits.length} matches for "${args.pattern}"\n\n` +
                        hits
                            .map((h) => `📍 ${h.file}:${h.line}:${h.column}\n` +
                            `   Line: ${h.lineText.trim()}\n` +
                            `   Match: "${h.matchText}" [offset ${h.startOffset}-${h.endOffset}]`)
                            .join("\n\n")),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error searching: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(rgAdvancedSearchTool);
    // ========================================================================
    // POWER TOOLS - File Discovery (Advanced)
    // ========================================================================
    const fdAdvancedListTool = vscode.lm.registerTool("fdAdvancedList", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const files = (0, copilot_toolbelt_1.fdAdvancedList)(args);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`📁 Found ${files.length} files${args.cwd ? ` in ${args.cwd}` : ""}\n\n` +
                        files
                            .map((f) => `- ${f.path}${f.type ? ` [${f.type}]` : ""}`)
                            .join("\n")),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error listing files: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(fdAdvancedListTool);
    // ========================================================================
    // PS-LINTER TOOLS - PowerShell Static Analysis
    // ========================================================================
    const lintPowerShellTool = vscode.lm.registerTool("lintPowerShell", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const results = await (0, copilot_toolbelt_1.lintPowerShell)(args);
                // Format output
                const formatted = (0, copilot_toolbelt_1.formatLintResults)(results);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(formatted),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error linting PowerShell: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(lintPowerShellTool);
    // ========================================================================
    // STRUCTURAL LINTER - TypeScript Syntax Validation
    // ========================================================================
    const lintTypeScriptTool = vscode.lm.registerTool("lintTypeScript", {
        invoke: async (options, token) => {
            try {
                const args = options.input;
                // Call real implementation
                const results = await (0, copilot_toolbelt_1.lintTypeScript)(args);
                // Format output
                const formatted = (0, copilot_toolbelt_1.formatStructuralLintResults)(results);
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(formatted),
                ]);
            }
            catch (error) {
                return new vscode.LanguageModelToolResult([
                    new vscode.LanguageModelTextPart(`❌ Error linting TypeScript: ${error.message}`),
                ]);
            }
        },
    });
    context.subscriptions.push(lintTypeScriptTool);
    // ========================================================================
    // SUMMARY
    // ========================================================================
    const registeredTools = [
        "sendToInteractiveShell",
        "readJsonlWindow",
        "rgAdvancedSearch",
        "fdAdvancedList",
        "lintPowerShell",
        "lintTypeScript",
    ];
    console.log(`✅ Registered ${registeredTools.length} chat tools:`, registeredTools);
    console.log("🎯 All tools using advanced implementations from copilot-toolbelt");
}
function deactivate() {
    console.log("👋 Copilot Toolbelt extension deactivated");
}
//# sourceMappingURL=extension.js.map