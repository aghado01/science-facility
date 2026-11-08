import * as vscode from "vscode";

// Import toolbelt functions
import {
  fdAdvancedList,
  type FdAdvancedListArgs,
  formatLintResults,
  formatStructuralLintResults,
  // JSO Blackbelt
  lintPowerShell,
  // Power Tools - Advanced
  lintTypeScript,
  type LintTypeScriptOptions,
  type PSLintArgs,
  readJsonlWindow,
  rgAdvancedSearch,
  type RgAdvancedSearchArgs,
  // PS-Linter
  // Safe Shell
  sendToInteractiveShell,
  type ShellCommandArgs,
} from "./toolbelt/copilot-toolbelt";

// Import parallel tools
import * as parallelTools from "./toolbelt/parallel-tools";

// Import supervisor bridge for status commands
import { supervisorBridge } from "./toolbelt/supervisor-bridge";

// Import primer
import { registerPrimer } from "./toolbelt/copilot-primer";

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

export async function activate(context: vscode.ExtensionContext) {
  console.log("🚀 Copilot Toolbelt extension is now active!");

  // ========================================================================
  // PARALLEL TOOLS - Initialize Supervisor
  // ========================================================================

  try {
    console.log("⚙️ Initializing parallel processing supervisor...");
    await parallelTools.initialize(context.extensionPath);
    console.log("✅ Supervisor initialized successfully");
  } catch (error) {
    console.error("❌ Failed to initialize supervisor:", error);
    vscode.window.showErrorMessage(
      `Failed to initialize parallel processing: ${error}`
    );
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

  registerPrimer(context);

  // ========================================================================
  // SAFE SHELL TOOLS - Terminal Command Execution
  // ========================================================================

  const sendToShellTool = vscode.lm.registerTool("sendToInteractiveShell", {
    invoke: async (options, token) => {
      try {
        const args = options.input as ShellCommandArgs;

        // Call real implementation
        const result = await sendToInteractiveShell(args);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ ${
              result.message ?? "Command dispatched to interactive shell"
            }\n` + (result.sessionId ? `Session: ${result.sessionId}` : "")
          ),
        ]);
      } catch (error: any) {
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
        const args = options.input as {
          filePath: string;
          skip?: number;
          take?: number;
        };

        // Call real implementation
        const records = await readJsonlWindow(
          args.filePath,
          args.skip,
          args.take
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `📄 Read ${
              records.length
            } records from JSONL\n\n\`\`\`json\n${JSON.stringify(
              records,
              null,
              2
            )}\n\`\`\``
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error reading JSONL: ${error.message}`
          ),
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
        const args = options.input as RgAdvancedSearchArgs;

        // Call real implementation
        const hits = rgAdvancedSearch(args);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `🔍 Found ${hits.length} matches for "${args.pattern}"\n\n` +
              hits
                .map(
                  (h) =>
                    `📍 ${h.file}:${h.line}:${h.column}\n` +
                    `   Line: ${h.lineText.trim()}\n` +
                    `   Match: "${h.matchText}" [offset ${h.startOffset}-${h.endOffset}]`
                )
                .join("\n\n")
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error searching: ${error.message}`
          ),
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
        const args = options.input as FdAdvancedListArgs;

        // Call real implementation
        const files = fdAdvancedList(args);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `📁 Found ${files.length} files${
              args.cwd ? ` in ${args.cwd}` : ""
            }\n\n` +
              files
                .map((f) => `- ${f.path}${f.type ? ` [${f.type}]` : ""}`)
                .join("\n")
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error listing files: ${error.message}`
          ),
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
        const args = options.input as PSLintArgs;

        // Call real implementation
        const results = await lintPowerShell(args);

        // Format output
        const formatted = formatLintResults(results);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(formatted),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error linting PowerShell: ${error.message}`
          ),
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
        const args = options.input as LintTypeScriptOptions;

        // Call real implementation
        const results = await lintTypeScript(args);

        // Format output
        const formatted = formatStructuralLintResults(results);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(formatted),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error linting TypeScript: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(lintTypeScriptTool);

  // ========================================================================
  // PARALLEL PROCESSING TOOLS
  // ========================================================================

  const startParallelJobTool = vscode.lm.registerTool("startParallelJob", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          script: string;
          options?: any;
        };

        const jobId = await parallelTools.startParallelJob(
          args.script,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Parallel job started: ${jobId}\n\nUse checkJobStatus("${jobId}") to monitor progress.`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting job: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(startParallelJobTool);

  const checkJobStatusTool = vscode.lm.registerTool("checkJobStatus", {
    invoke: async (options, token) => {
      try {
        const args = options.input as { jobId: string };
        const status = await parallelTools.checkJobStatus(args.jobId);

        if (!status) {
          return new vscode.LanguageModelToolResult([
            new vscode.LanguageModelTextPart(`❓ Job ${args.jobId} not found`),
          ]);
        }

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `📊 Job Status: ${status}\n\nJob ID: ${args.jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error checking status: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(checkJobStatusTool);

  const getJobResultsTool = vscode.lm.registerTool("getJobResults", {
    invoke: async (options, token) => {
      try {
        const args = options.input as { jobId: string };
        const results = await parallelTools.getJobResults(args.jobId);

        if (!results) {
          return new vscode.LanguageModelToolResult([
            new vscode.LanguageModelTextPart(
              `❓ No results found for job ${args.jobId}`
            ),
          ]);
        }

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Job Results (${
              results.length
            } items):\n\n\`\`\`json\n${JSON.stringify(
              results,
              null,
              2
            )}\n\`\`\``
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error getting results: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(getJobResultsTool);

  const cancelJobTool = vscode.lm.registerTool("cancelJob", {
    invoke: async (options, token) => {
      try {
        const args = options.input as { jobId: string };
        const success = await parallelTools.cancelJob(args.jobId);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            success
              ? `✅ Job ${args.jobId} cancelled successfully`
              : `❌ Failed to cancel job ${args.jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error cancelling job: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(cancelJobTool);

  const getAllJobsTool = vscode.lm.registerTool("getAllJobs", {
    invoke: async (options, token) => {
      try {
        const jobs = parallelTools.getAllJobs();

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `📋 All Jobs (${jobs.length}):\n\n\`\`\`json\n${JSON.stringify(
              jobs,
              null,
              2
            )}\n\`\`\``
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error getting jobs: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(getAllJobsTool);

  const getJobsByStatusTool = vscode.lm.registerTool("getJobsByStatus", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          status: "pending" | "running" | "completed" | "failed" | "cancelled";
        };
        const jobs = parallelTools.getJobsByStatus(args.status);

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `📋 Jobs with status "${args.status}" (${
              jobs.length
            }):\n\n\`\`\`json\n${JSON.stringify(jobs, null, 2)}\n\`\`\``
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error getting jobs: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(getJobsByStatusTool);

  const parforeachTool = vscode.lm.registerTool("parforeach", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          items: any[];
          scriptBlock: string;
          options?: any;
        };

        const jobId = await parallelTools.parforeach(
          args.items,
          args.scriptBlock,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Parallel foreach started: ${jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting parforeach: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(parforeachTool);

  const parforTool = vscode.lm.registerTool("parfor", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          count: number;
          scriptBlock: string;
          options?: any;
        };

        const jobId = await parallelTools.parfor(
          args.count,
          args.scriptBlock,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(`✅ Parallel for started: ${jobId}`),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting parfor: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(parforTool);

  const parrangeTool = vscode.lm.registerTool("parrange", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          range: number[] | [number, number];
          scriptBlock: string;
          options?: any;
        };

        const jobId = await parallelTools.parrange(
          args.range,
          args.scriptBlock,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Parallel range started: ${jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting parrange: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(parrangeTool);

  const parwhileTool = vscode.lm.registerTool("parwhile", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          condition: string;
          scriptBlock: string;
          options?: any;
        };

        const jobId = await parallelTools.parwhile(
          args.condition,
          args.scriptBlock,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Parallel while loop started: ${jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting parwhile: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(parwhileTool);

  const paruntilTool = vscode.lm.registerTool("paruntil", {
    invoke: async (options, token) => {
      try {
        const args = options.input as {
          condition: string;
          scriptBlock: string;
          options?: any;
        };

        const jobId = await parallelTools.paruntil(
          args.condition,
          args.scriptBlock,
          args.options || {}
        );

        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `✅ Parallel until loop started: ${jobId}`
          ),
        ]);
      } catch (error: any) {
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(
            `❌ Error starting paruntil: ${error.message}`
          ),
        ]);
      }
    },
  });

  context.subscriptions.push(paruntilTool);

  // ========================================================================
  // UTILITY COMMANDS
  // ========================================================================

  // Supervisor Status Command
  const supervisorStatusCommand = vscode.commands.registerCommand(
    "vscodepilot-toolbelt.supervisorStatus",
    () => {
      const status = supervisorBridge.getStatus();
      const message = `Supervisor Status:
- Initialized: ${status.initialized}
- Restart Count: ${status.restartCount}
- Pending Requests: ${status.pendingRequests}`;

      vscode.window.showInformationMessage(message);
      console.log("[Supervisor Status]", status);
    }
  );
  context.subscriptions.push(supervisorStatusCommand);

  // Restart Supervisor Command
  const restartSupervisorCommand = vscode.commands.registerCommand(
    "vscodepilot-toolbelt.restartSupervisor",
    async () => {
      try {
        vscode.window.showInformationMessage("Restarting supervisor...");
        await supervisorBridge.shutdown();
        await supervisorBridge.initialize(
          context.extensionPath,
          vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || process.cwd()
        );
        vscode.window.showInformationMessage(
          "✅ Supervisor restarted successfully"
        );
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        vscode.window.showErrorMessage(`Failed to restart supervisor: ${msg}`);
      }
    }
  );
  context.subscriptions.push(restartSupervisorCommand);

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

  console.log(
    `✅ Registered ${registeredTools.length} chat tools:`,
    registeredTools
  );
  console.log(
    "🎯 All tools using advanced implementations from copilot-toolbelt"
  );
}

export function deactivate() {
  console.log("👋 Copilot Toolbelt extension deactivated");
}
