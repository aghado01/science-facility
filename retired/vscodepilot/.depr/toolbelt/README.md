# Copilot Toolbelt

**TypeScript tooling infrastructure for VS Code Copilot Chat integration**

---

## 📁 Directory Structure

```
toolbelt/
├── 📄 Core Modules (Active Implementation)
│   ├── safe-shell.ts         - Gargoyle-resistant terminal commands
│   ├── safe-shell.d.ts       - Type definitions for safe-shell
│   ├── jso-belt.ts           - JSONL/JSON utilities & PowerShell bridge
│   └── copilot-toolbelt.ts   - Main export point (search, lint, scaffold)
│
├── ⚙️ Configuration
│   ├── package.json          - Node.js dependencies
│   ├── tsconfig.json         - TypeScript compiler config
│   └── copilot-tools-instructions.md - Usage guidelines for Copilot
│
├── 📚 docs/ - Reference Documentation
│   ├── VSCODE-TOOL-INTEGRATION.md  - Primer on VS Code tool API
│   ├── SAFE-SHELL-DESIGN.md        - Safe shell architecture
│   ├── SAFE-SHELL-CHEATSHEET.md    - Quick reference for safe-shell
│   └── INTEGRATION-GUIDE.md        - Extension integration steps
│
├── 📊 reports/ - Status & Planning
│   ├── CONSOLIDATION-ANALYSIS.md   - Module analysis & decisions
│   ├── SAFE-SHELL-SUMMARY.md       - Project summary
│   ├── SAFE-SHELL-INDEX.md         - Documentation index
│   ├── POWERSHELL-TOOLS-PLAN.md    - PowerShell tooling roadmap
│   ├── THIS-IS-BUILT.md            - Build status
│   └── Perplexity-safe-shell-access.md - Original design guidance
│
├── 💬 .discussion/ - Design Discussions
│   └── Perplexity-TS-Tools-discussion.md
│
└── 🗄️ .depr/ - Deprecated Code
    ├── tool-ready.ts                    - Superseded by jso-belt exports
    ├── Perplexity-TS-Toolbelt-full.ts   - Reference implementation
    └── safe-interactive-shell.ts        - Superseded by safe-shell.ts
```

---

## 🎯 Module Overview

### 1. **safe-shell.ts** ✅ Complete

**Purpose**: Gargoyle-resistant shell access for PowerShell commands

**Status**: Production-ready, fully documented

**Key Functions**:
- `sendToInteractiveShell()` - Send command to terminal (fire-and-forget)
- `getLastCommand()` - Read last command result from JSONL dump
- `readConsoleDump()` - Query console history with filters
- `getErrorCommands()` - Find failed commands
- `getTodaysDumpPath()` - Get current dump file path

**Documentation**:
- `docs/SAFE-SHELL-DESIGN.md` - Complete architecture
- `docs/SAFE-SHELL-CHEATSHEET.md` - Quick reference
- `docs/INTEGRATION-GUIDE.md` - Extension integration steps

**Integration**: Ready for VS Code `vscode.chat.registerChatTool()` registration

---

### 2. **jso-belt.ts** ⚠️ Needs Refactoring

**Purpose**: JSONL processing, JSON utilities, PowerShell bridge

**Status**: Core primitives complete, needs tool-shaped wrappers

**Current State**:
- ✅ PowerShell bridge (`execJsoPowerShell`)
- ✅ JSONL streaming (`streamJsonl`)
- ✅ Bloom filters, binary indexing
- ✅ Hash utilities
- ⏳ Need tool-shaped exports (see Todo #3)

**TODO**:
- Add `readJsonlWindow()` wrapper
- Add `canonicalJson()` wrapper
- Add `getPathHash()` wrapper
- Add `deduplicateJsonlTool()` wrapper

**Documentation**: `QUICK-REFERENCE.md` (JSO belt operations)

---

### 3. **copilot-toolbelt.ts** ❌ Stub

**Purpose**: Main export point for search, lint, scaffold tools

**Status**: Minimal stub, needs implementation

**Planned Features**:
- `rgSearch()` - ripgrep pattern search
- `fdList()` - fd file listing
- `psLintTool()` - PSScriptAnalyzer wrapper
- `psScaffoldTool()` - Plaster scaffolding wrapper

**TODO**: Implement per todo list items #4, #5, #6

---

## 🚀 VS Code Tool Integration

### What It Means

You're preparing these TypeScript functions to be registered as **Copilot Chat Tools** using the VS Code Extension API.

**Flow**:
```
User types in Copilot Chat
    ↓
Copilot decides to invoke a tool
    ↓
VS Code calls your registered handler
    ↓
Your TypeScript function executes
    ↓
Result returned to Copilot
    ↓
Copilot formats response for user
```

### Registration Pattern

```typescript
import * as vscode from 'vscode';
import * as safeShell from './toolbelt/safe-shell';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.chat.registerChatTool(
      'sendShellCommand',
      'Send a command to PowerShell terminal',
      async (request: vscode.ChatToolRequest) => {
        const command = request.parameters.command as string;
        const result = await safeShell.sendToInteractiveShell({ command });
        return {
          content: new vscode.MarkdownString(`✅ ${result.message}`),
          metadata: result
        };
      }
    )
  );
}
```

**See**: `docs/VSCODE-TOOL-INTEGRATION.md` for complete primer

---

## 📋 Integration Status

### Ready to Register (safe-shell.ts)

| Tool Name | Function | Status |
|-----------|----------|--------|
| `sendShellCommand` | `sendToInteractiveShell()` | ✅ Ready |
| `getLastCommandResult` | `getLastCommand()` | ✅ Ready |
| `readConsoleHistory` | `readConsoleDump()` | ✅ Ready |

### Needs Tool Wrappers (jso-belt.ts)

| Tool Name | Function | Status |
|-----------|----------|--------|
| `readJsonlWindow` | Need wrapper | ⏳ Todo #3 |
| `canonicalJson` | Need wrapper | ⏳ Todo #3 |
| `getPathHash` | Need wrapper | ⏳ Todo #3 |

### Needs Implementation (copilot-toolbelt.ts)

| Tool Name | Function | Status |
|-----------|----------|--------|
| `rgSearch` | Need implementation | ⏳ Todo #4 |
| `fdList` | Need implementation | ⏳ Todo #4 |
| `psLintTool` | Need implementation | ⏳ Todo #5 |
| `psScaffoldTool` | Need implementation | ⏳ Todo #6 |

---

## 🛠️ Quick Start

### 1. Review Documentation

```bash
# Understand what you're building
cat docs/VSCODE-TOOL-INTEGRATION.md

# Learn safe-shell API
cat docs/SAFE-SHELL-CHEATSHEET.md
```

### 2. Install Dependencies

```bash
cd toolbelt/
npm install
```

### 3. Compile TypeScript

```bash
npx tsc
```

### 4. Start Integration

Create `extension.ts` in your VS Code extension:

```typescript
import * as safeShell from './tools/safe-shell';
import * as jsoBelt from './tools/jso-belt';

export function activate(context: vscode.ExtensionContext) {
  // Register safe-shell tools first (they're complete)
  registerSafeShellTools(context);

  // Add JSO belt tools as you implement wrappers
  // registerJsoBeltTools(context);
}
```

**See**: `docs/INTEGRATION-GUIDE.md` for step-by-step instructions

---

## 📖 Documentation

### Core References

- **docs/VSCODE-TOOL-INTEGRATION.md** - What tool integration means, how it works
- **docs/SAFE-SHELL-DESIGN.md** - Safe shell architecture, API reference
- **docs/SAFE-SHELL-CHEATSHEET.md** - Quick reference for safe-shell
- **docs/INTEGRATION-GUIDE.md** - Extension integration steps
- **QUICK-REFERENCE.md** - JSO belt operations reference

### Status Reports

- **reports/CONSOLIDATION-ANALYSIS.md** - Module analysis
- **reports/SAFE-SHELL-SUMMARY.md** - Project summary
- **reports/SAFE-SHELL-INDEX.md** - Documentation index

### Planning

- **reports/POWERSHELL-TOOLS-PLAN.md** - PowerShell tooling roadmap
- **.discussion/Perplexity-TS-Tools-discussion.md** - Design discussions

---

## 🔄 Todo List

Current work items (see `<todoList>` in conversation):

1. ✅ **Consolidation Analysis** - Complete
2. ⏳ **Refine PowerShell bridge** - jso-belt.ts generic typing
3. ⏳ **Create tool-shaped wrappers** - jso-belt.ts exports
4. ⏳ **Implement search tools** - power-tools.ts (rg/fd)
5. ⏳ **PSScriptAnalyzer wrapper** - psLintTool()
6. ⏳ **Plaster scaffolding** - psScaffoldTool()
7. ⏳ **Consolidate exports** - copilot-toolbelt.ts main export
8. ⏳ **Update instructions** - copilot-tools-instructions.md
9. ⏳ **Package.json & tsconfig** - Verify build setup
10. ⏳ **Test harness** - test-toolbelt.ts
11. ⏳ **Architecture docs** - Update README (this file)
12. ⏳ **Clean up deprecated** - Move to .depr/

---

## 🎯 Next Steps

### Immediate (Today)

1. ✅ Run cleanup script to organize directory
2. ✅ Review `docs/VSCODE-TOOL-INTEGRATION.md`
3. ⏳ Start VS Code extension integration with safe-shell tools

### Short-term (This Week)

1. Implement tool wrappers in jso-belt.ts
2. Register jso-belt tools in extension.ts
3. Test end-to-end with Copilot Chat

### Medium-term (Next Sprint)

1. Implement search tools (rg/fd)
2. Implement PowerShell tools (lint/scaffold)
3. Complete test harness
4. Production deployment

---

## 🧪 Testing

### Manual Testing

1. Install extension in VS Code
2. Open Copilot Chat
3. Try: `@workspace send shell command to run Get-Date`
4. Verify tool is invoked and result is shown

### Unit Testing

```typescript
// test/tools.test.ts
import * as assert from 'assert';
import { sendToInteractiveShell } from '../safe-shell';

test('sendToInteractiveShell returns immediately', async () => {
  const start = Date.now();
  const result = await sendToInteractiveShell({ command: 'echo test' });
  const elapsed = Date.now() - start;

  assert.ok(result.ok);
  assert.ok(elapsed < 1000);
});
```

---

## 📝 Notes

### Gargoyle Resistance

The **safe-shell** module is designed to eliminate "gargoyle loops" (blocking indefinitely on terminal output):

- ✅ Commands sent to terminal with `sendText()` (fire-and-forget)
- ✅ Results read from JSONL dump files (durable artifacts)
- ✅ Never blocks VS Code UI thread
- ✅ Never waits on terminal state

### PowerShell Bridge

The **jso-belt** module uses `execSync` to call PowerShell:

- ✅ Not a gargoyle risk (synchronous is fine for fast operations)
- ✅ Returns immediately for hash/JSONL operations
- ⚠️ Use `sendToInteractiveShell` for long-running commands

### TypeScript Configuration

- **Target**: ES2020
- **Module**: CommonJS
- **Dependencies**: None external (except `@types/node`)
- **Build**: `npx tsc` compiles to JavaScript

---

## 🤝 Contributing

When adding new tools:

1. Implement function in appropriate module
2. Add JSDoc comments
3. Update this README
4. Add to `copilot-tools-instructions.md`
5. Register in extension.ts
6. Add tests

---

## 📄 License

(Project license goes here)

---

**Status**: ✅ Safe-shell complete, jso-belt needs wrappers, copilot-toolbelt needs implementation
**Last Updated**: 2025-11-16
**Next Action**: Register safe-shell tools in VS Code extension
