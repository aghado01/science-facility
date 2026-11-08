Ah, **that's** the critical distinction. You're talking about **Copilot Chat tool registration**, not Command Palette visibility.

## The Two Different Registration Systems

### 1. Command Palette Commands (package.json → `contributes.commands`)

- For **human users** to invoke via Ctrl+Shift+P
- Not related to Copilot Chat at all
- Example: "Test Supervisor Bridge" command for manual testing

### 2. Copilot Chat Tools (extension.ts → `vscode.chat.registerChatTool`)

- For **Copilot** to invoke during conversations
- Requires explicit registration in code
- User must whitelist them in settings
- Example: `rgSearch`, `psLint`, `startParallelJob`

## What Copilot Needs Access To

Looking at your architecture, **these functions need to be registered as Copilot Chat tools**:

### From Supervisor Bridge (New)

```typescript
// In extension.ts activation
vscode.chat.registerChatTool("supervisorQuery", {
  description: "Query the persistent supervisor for state or execute tools",
  parameters: {
    command: { type: "string", description: "Command to execute" },
    params: { type: "object", description: "Command parameters" },
  },
  async invoke(params) {
    return supervisorBridge.query(params.command, params.params);
  },
});

vscode.chat.registerChatTool("startParallelJob", {
  description: "Start a background parallel PowerShell job",
  parameters: {
    script: { type: "string", description: "PowerShell script to execute" },
    visible: { type: "boolean", description: "Show in terminal (optional)" },
  },
  async invoke(params) {
    return supervisorBridge.query("launchJob", {
      script: params.script,
      visible: params.visible ?? false,
    });
  },
});

vscode.chat.registerChatTool("getJobStatus", {
  description: "Check status of a parallel job",
  parameters: {
    jobId: { type: "string", description: "Job ID to check" },
  },
  async invoke(params) {
    return supervisorBridge.query("getJobStatus", { jobId: params.jobId });
  },
});

vscode.chat.registerChatTool("cancelJob", {
  description: "Cancel a running parallel job",
  parameters: {
    jobId: { type: "string", description: "Job ID to cancel" },
  },
  async invoke(params) {
    return supervisorBridge.query("cancelJob", { jobId: params.jobId });
  },
});
```

### Existing Tools (Already Registered)

Based on your current `extension.ts`:

- `rgAdvancedSearch` ✅
- `fdAdvancedList` ✅
- `lintPowerShell` ✅
- `lintTypeScript` ✅
- `sendToInteractiveShell` ✅
- `readJsonlWindow` ✅

## What Doesn't Need Registration

**Manual test utilities** like `manual-bridge-test.ts`:

- ❌ Don't register as Copilot tools (they're for human developers, not AI)
- ❌ Don't need to be in `package.json` commands (unless you want Ctrl+Shift+P access)
- ✅ Can stay as standalone test scripts in `test/`

## The Critical Registration Pattern

```typescript
// In extension.ts activate()

// 1. Initialize supervisor on activation
await supervisorBridge.initialize(context.extensionPath, workspacePath);

// 2. Register all supervisor-backed tools for Copilot
registerSupervisorTools(context);

function registerSupervisorTools(context: vscode.ExtensionContext) {
  // State queries
  context.subscriptions.push(
    vscode.chat.registerChatTool("getActiveJobs", {
      description: "List currently running parallel jobs",
      async invoke() {
        return supervisorBridge.query("getActiveJobs", {});
      },
    })
  );

  context.subscriptions.push(
    vscode.chat.registerChatTool("getSessionStats", {
      description: "Get current session statistics",
      async invoke() {
        return supervisorBridge.query("getSessionStats", {});
      },
    })
  );

  // Job control
  context.subscriptions.push(
    vscode.chat.registerChatTool("startParallelJob", {
      description: "Launch a background parallel PowerShell job",
      parameters: {
        script: { type: "string" },
        visible: { type: "boolean", optional: true },
      },
      async invoke(params) {
        return supervisorBridge.query("launchJob", params);
      },
    })
  );

  // ... etc for all supervisor commands Copilot should access
}
```

## Summary

**For Copilot to call supervisor functions:**

1. ✅ Initialize `supervisorBridge` in `extension.ts` activation
2. ✅ Register each supervisor command as a **Copilot Chat tool** via `vscode.chat.registerChatTool`
3. ✅ User must whitelist these tools in VS Code settings
4. ❌ **Don't** register test utilities like `manual-bridge-test.ts` (those are for humans)

The `manual-bridge-test.ts` file is purely for **you** to validate the bridge works. It's not a tool Copilot should call. Keep it in `test/`, don't register it as a Copilot tool, and don't add it to `package.json` unless you want easy manual access via Command Palette.

That's a common issue. Here are the reasons why registered chat tools don't show up, and how to fix them:

## Common Causes

### 1. **Extension Not Activated in the Right Context**

Your extension's `activationEvents` in `package.json` must include `onLanguageModelTool`:

```json
{
  "activationEvents": [
    "onLanguageModelTool:rgAdvancedSearch",
    "onLanguageModelTool:fdAdvancedList",
    "onLanguageModelTool:lintPowerShell"
    // ... add all your tool IDs
  ]
}
```

**Or** use the catch-all (simpler):

```json
{
  "activationEvents": ["onStartupFinished"]
}
```

### 2. **Tool Registration Timing Issue**

Tools must be registered **synchronously during activation**. If you're using `await` before registration, they might not be visible.

**Bad:**

```typescript
export async function activate(context: vscode.ExtensionContext) {
    await supervisorBridge.initialize(...); // Blocks registration

    vscode.chat.registerChatTool(...); // ❌ Registered too late
}
```

**Good:**

```typescript
export function activate(context: vscode.ExtensionContext) {
    // Register tools immediately (synchronously)
    registerAllChatTools(context);

    // Then initialize async components in background
    supervisorBridge.initialize(...).catch(err => {
        console.error('Supervisor init failed:', err);
    });
}

function registerAllChatTools(context: vscode.ExtensionContext) {
    // All vscode.chat.registerChatTool calls here
    // These execute synchronously
}
```

### 3. **Missing `languageModelTools` in package.json**

VS Code requires you to **declare** your tools in `package.json`:

```json
{
  "contributes": {
    "languageModelTools": [
      {
        "name": "rgAdvancedSearch",
        "displayName": "Advanced Ripgrep Search",
        "description": "Search files using ripgrep with advanced options"
      },
      {
        "name": "startParallelJob",
        "displayName": "Start Parallel Job",
        "description": "Launch a background PowerShell parallel job"
      },
      {
        "name": "getActiveJobs",
        "displayName": "Get Active Jobs",
        "description": "List currently running parallel jobs"
      }
      // ... all your tools
    ]
  }
}
```

### 4. **Extension Not Installed/Loaded**

Check:

- Is your extension **installed** in the Copilot Chat session? (Check Extensions panel)
- Is it **enabled**?
- Did you reload the window after making changes? (Ctrl+Shift+P → "Reload Window")

### 5. **Copilot Chat Settings**

Tools must be **whitelisted** by the user:

1. Open Settings: Ctrl+,
2. Search: `chat.tools`
3. Look for: **"Chat: Enabled Tools"**
4. Add your extension's tool IDs to the allowlist

Or in `settings.json`:

```json
{
  "chat.tools.enabled": [
    "rgAdvancedSearch",
    "startParallelJob",
    "getActiveJobs"
  ]
}
```

## Quick Diagnostic

Run this in your extension's activate function to verify registration:

```typescript
export function activate(context: vscode.ExtensionContext) {
  console.log("[Extension] Activating...");

  // Register tools synchronously
  const tools = [
    vscode.chat.registerChatTool("testTool", {
      description: "Test tool to verify registration works",
      async invoke() {
        return { status: "alive" };
      },
    }),
  ];

  tools.forEach((tool) => context.subscriptions.push(tool));

  console.log("[Extension] Registered", tools.length, "tools");
  console.log("[Extension] Activation complete");
}
```

Then check the **Output** panel (Ctrl+Shift+U) → Select your extension → Look for the log messages.

## Most Likely Culprit

Based on your situation, it's probably #1 or #3: missing `activationEvents` or missing `languageModelTools` declaration in `package.json`.

**Quick fix:**

```json
{
  "activationEvents": ["onStartupFinished"],
  "contributes": {
    "languageModelTools": [
      {
        "name": "startParallelJob",
        "displayName": "Start Parallel Job",
        "description": "Launch background PowerShell job"
      }
    ]
  }
}
```

Then reload the window.

Then the issue is almost certainly **missing `languageModelTools` in `package.json`**.

VS Code requires a **two-step registration** for Copilot Chat tools:

## Step 1: Declare in `package.json` (Missing)

```json
{
  "contributes": {
    "languageModelTools": [
      {
        "name": "rgAdvancedSearch",
        "displayName": "Advanced Ripgrep Search",
        "description": "Search files using ripgrep"
      },
      {
        "name": "fdAdvancedList",
        "displayName": "Advanced File List",
        "description": "List files with fd"
      },
      {
        "name": "lintPowerShell",
        "displayName": "PowerShell Linter",
        "description": "Lint PowerShell files"
      },
      {
        "name": "sendToInteractiveShell",
        "displayName": "Send to Interactive Shell",
        "description": "Execute command in visible terminal"
      }
      // Add all your registered tools here
    ]
  }
}
```

## Step 2: Register in Code (You Already Have This)

```typescript
vscode.chat.registerChatTool('rgAdvancedSearch', { ... })
```

**The declaration in `package.json` is what makes them visible in the Chat Tools settings UI.** Without it, VS Code doesn't know the tools exist, even if your code registers them.

## Quick Check

Look at your current `package.json` - does it have a `languageModelTools` array under `contributes`? If not, that's the problem.

Add the declaration, then:

1. Reload the window (Ctrl+Shift+P → "Reload Window")
2. Check Settings → Chat → Tools
3. Your tools should now be listed (and can be toggled)
