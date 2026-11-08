"use strict";
/**
 * Manual Bridge Test
 *
 * Run this from the VS Code Command Palette to test the supervisor bridge manually.
 * This avoids needing test framework setup.
 *
 * Usage:
 * 1. Open this workspace in VS Code
 * 2. Press F5 to launch extension development host
 * 3. Press Ctrl+Shift+P and run: "Test Supervisor Bridge"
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
exports.testSupervisorBridge = testSupervisorBridge;
exports.registerManualBridgeTest = registerManualBridgeTest;
const vscode = __importStar(require("vscode"));
const supervisor_bridge_1 = require("./toolbelt/supervisor-bridge");
async function testSupervisorBridge(context) {
    const outputChannel = vscode.window.createOutputChannel("Supervisor Bridge Test");
    outputChannel.show();
    try {
        outputChannel.appendLine("=== Supervisor Bridge Manual Test ===\n");
        // Step 1: Initialize
        outputChannel.appendLine("[1/5] Initializing supervisor...");
        const extensionPath = context.extensionPath;
        const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd();
        outputChannel.appendLine(`  Extension path: ${extensionPath}`);
        outputChannel.appendLine(`  Workspace path: ${workspacePath}`);
        await supervisor_bridge_1.supervisorBridge.initialize(extensionPath, workspacePath);
        outputChannel.appendLine("  ✓ Supervisor initialized\n");
        // Step 2: Ping test
        outputChannel.appendLine("[2/5] Testing ping...");
        const pingResult = await supervisor_bridge_1.supervisorBridge.ping();
        outputChannel.appendLine(`  ✓ Ping successful`);
        outputChannel.appendLine(`    Status: ${pingResult.status}`);
        outputChannel.appendLine(`    PID: ${pingResult.pid}`);
        outputChannel.appendLine(`    Uptime: ${pingResult.uptime}s\n`);
        // Step 3: Health check
        outputChannel.appendLine("[3/5] Testing health check...");
        const isHealthy = await supervisor_bridge_1.supervisorBridge.healthCheck();
        outputChannel.appendLine(`  ✓ Health check: ${isHealthy ? "PASS" : "FAIL"}\n`);
        // Step 4: Status check
        outputChannel.appendLine("[4/5] Checking status...");
        const status = supervisor_bridge_1.supervisorBridge.getStatus();
        outputChannel.appendLine(`  Initialized: ${status.initialized}`);
        outputChannel.appendLine(`  Restart count: ${status.restartCount}`);
        outputChannel.appendLine(`  Pending requests: ${status.pendingRequests}\n`);
        // Step 5: Start a test job
        outputChannel.appendLine("[5/5] Starting test job...");
        const jobId = `test_${Date.now()}`;
        const script = "1..5 | ForEach-Object { $_ * 2 }";
        const jobResult = await supervisor_bridge_1.supervisorBridge.startParallelJob(jobId, script, {
            visible: false,
        });
        outputChannel.appendLine(`  ✓ Job dispatched: ${jobResult.jobId}`);
        outputChannel.appendLine(`    Worker PID: ${jobResult.pid}`);
        outputChannel.appendLine(`    Result path: ${jobResult.resultPath}`);
        outputChannel.appendLine(`    Signal path: ${jobResult.signalPath}\n`);
        outputChannel.appendLine("=== All Tests Passed ===\n");
        vscode.window.showInformationMessage("Supervisor bridge test passed! ✅");
    }
    catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        outputChannel.appendLine(`\n❌ Test failed: ${errorMsg}`);
        outputChannel.appendLine(`Stack: ${error instanceof Error ? error.stack : "N/A"}`);
        vscode.window.showErrorMessage(`Supervisor bridge test failed: ${errorMsg}`);
        throw error;
    }
}
// Command to register in extension.ts
function registerManualBridgeTest(context) {
    const disposable = vscode.commands.registerCommand("vscodepilot-toolbelt.testSupervisorBridge", async () => {
        try {
            await testSupervisorBridge(context);
        }
        catch (error) {
            // Error already logged in testSupervisorBridge
        }
    });
    context.subscriptions.push(disposable);
}
//# sourceMappingURL=manual-bridge-test.js.map