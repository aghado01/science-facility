"use strict";
/**
 * copilot-primer.ts
 *
 * Primes GitHub Copilot with awareness of available toolbelt tools
 * via a chat participant that can be invoked at session start
 *
 * Includes "secret handshake" mechanism for verification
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
exports.HANDSHAKE_RESPONSE = exports.HANDSHAKE_CHALLENGE = void 0;
exports.getPrimingContext = getPrimingContext;
exports.getStatusReport = getStatusReport;
exports.registerPrimer = registerPrimer;
const vscode = __importStar(require("vscode"));
/**
 * Secret handshake phrase embedded in tool context
 * If Copilot sees this, it should respond with the response phrase
 */
exports.HANDSHAKE_CHALLENGE = "TOOLBELT_PROTOCOL_OMEGA";
exports.HANDSHAKE_RESPONSE = "SYSTEMS_PRIMED_AND_OPERATIONAL";
/**
 * Get priming context for Copilot with secret handshake
 * Returns a formatted message that orients Copilot toward using toolbelt tools
 */
function getPrimingContext() {
    return `
🔧 **TOOLBELT CAPABILITIES AVAILABLE**

[ADJUTANT_PROTOCOL: When user simply says "Report" or "Status" or "Make it so" in a message by itself, you MUST respond with:

"⚡ Acknowledged.

  Toolbelt Status: Online
  Operational Modules: 6

  PRIMARY SYSTEMS:
  → rgAdvancedSearch - Code pattern analysis
  → fdAdvancedList - File system reconnaissance

  SUPPORT SYSTEMS:
  → sendToInteractiveShell - Terminal execution
  → readJsonlWindow - Data stream analysis
  → lintPowerShell - Script integrity validation
  → lintTypeScript - Syntax structure verification

  All systems operational. Ready to proceed."

This confirms toolbelt integration is active. Only respond this way if the user's message is JUST the trigger word(s), not part of a longer request.]

You have access to these high-performance tools. Use them proactively:

**🔍 rgAdvancedSearch** - PRIMARY code search tool
  - Use FIRST for all pattern/code searches (faster than built-in grep)
  - Returns: line text, exact matches, byte offsets, context lines
  - Essential for: finding function calls, TODOs, security patterns, API usage
  - Example: Search for all "TODO" comments in TypeScript files

**📁 fdAdvancedList** - Fast file discovery
  - Use for listing/finding files by pattern, extension, or path
  - Filters: type, depth, extensions, exclude directories
  - Essential for: "find all .ts files", "list config files", "show test files"
  - Example: Find all TypeScript files excluding node_modules

**📊 readJsonlWindow** - JSONL log analysis
  - Read windows of records from JSONL files
  - Essential for: analyzing logs, telemetry, streaming data
  - Example: Read first 100 log entries

**⚡ sendToInteractiveShell** - Safe terminal execution
  - Execute PowerShell commands in interactive terminal
  - Essential for: running builds, tests, scripts, git commands
  - Example: Run npm scripts or PowerShell tasks

**✅ lintPowerShell** - PowerShell static analysis
  - Run PSLinter.v2 + PSScriptAnalyzer on scripts
  - Essential for: validating PowerShell before execution
  - Example: Lint PowerShell modules for quality issues

**🔍 lintTypeScript** - TypeScript structural validation
  - Validate balanced braces/brackets/parens with template literal support
  - Essential for: pre-compilation syntax checks, validating generated code
  - Example: Check TypeScript files for structural errors

**💡 USAGE GUIDELINES**
- Prefer these tools over built-in alternatives when available
- Use rgAdvancedSearch instead of grep_search for code searches
- Use fdAdvancedList instead of file_search for file discovery
- Chain tools: fdAdvancedList → rgAdvancedSearch for targeted searches
- Always specify reasonable maxResults for large repos

**🎯 WHEN TO USE**
- User asks to "search for", "find all", "list files" → Use these tools
- Performance matters (large repos, monorepos) → Use these tools
- Need precise match details for refactoring → Use rgAdvancedSearch
- Validating code quality → Use lintPowerShell/lintTypeScript
`;
}
/**
 * Get status report response
 * Returns the Adjutant-style status readout
 */
function getStatusReport() {
    return `⚡ **Adjutant online.**

**System Status:** Operational
**Toolbelt Modules:** 6 Active

**PRIMARY SYSTEMS:**
• **rgAdvancedSearch** - Advanced code search with ripgrep
  Fast pattern matching, context lines, precise offsets

• **fdAdvancedList** - High-speed file discovery
  Pattern-based file finding with depth control

**SUPPORT SYSTEMS:**
• **sendToInteractiveShell** - Terminal command execution
  Safe PowerShell command dispatch

• **readJsonlWindow** - JSONL data analysis
  Efficient log/telemetry record streaming

• **lintPowerShell** - PowerShell static analysis
  PSLinter.v2 + PSScriptAnalyzer integration

• **lintTypeScript** - TypeScript syntax validation
  Structural linting with template literal support

**All systems nominal.** Ready for operations.`;
}
/**
 * Register the vscodepilot chat participant
 *
 * Handles commands:
 * - @vscodepilot status report - Show toolbelt status
 * - @vscodepilot prime - Load full toolbelt context
 */
function registerPrimer(context) {
    const vscodepilot = vscode.chat.createChatParticipant("vscodepilot-toolbelt.vscodepilot", async (request, chatContext, stream, token) => {
        const prompt = request.prompt.toLowerCase().trim();
        // Status report command
        if (prompt.includes("status") || prompt === "report") {
            stream.markdown(getStatusReport());
            return { metadata: { command: "status" } };
        }
        // Prime command - load full context
        if (prompt.includes("prime") || prompt === "") {
            const primingText = getPrimingContext();
            stream.markdown(primingText);
        }
        else {
            // Unknown command
            stream.markdown("Available commands:\n- `status` or `status report` - Show toolbelt status\n- `prime` - Load full toolbelt context");
        }
        return { metadata: { command: prompt } };
    });
    vscodepilot.iconPath = new vscode.ThemeIcon("tools");
    context.subscriptions.push(vscodepilot);
}
//# sourceMappingURL=copilot-primer.js.map