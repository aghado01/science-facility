# STEP 1: USE CUSTOM INSTRUCTIONS AND CONTEXT FOR READING FILES

# Copilot Instructions for This Project

## Console History System

This project uses a custom console capture system:

- **Location:** `.copilot/dumps/YYYY-MM-DD.console.psd`
- **Format:** Pipe-delimited: `Timestamp|Type|Content`
- **Purpose:** Captures all terminal activity for context

### When to Check Console Dumps

When answering questions like:

- "What was the last error?"
- "What did I just run?"
- "Show recent terminal output"

**Always read** today's console dump first: `.copilot/dumps/2025-11-04.console.psd`

## Console Hazard Prevention

### Background Execution Protocol

When executing terminal commands:

- **NEVER await console logs** - this creates console hazard dependency
- **Use background execution** (`isBackground: true`) for safety
- **Avoid blocking on terminal output** - let commands complete independently

### Metacognitive Lambda Pattern

```
IF need_command_execution:
  launch_background()
  THEN check_artifacts()
  NOT await_console()
```

**Rationale:** Background execution respects cybernetic console architecture while avoiding epistemic dependency on native VS Code console output.

### The Real Test

Can you launch commands without awaiting results? Background mode = gargoyle-safe execution.

## Project Conventions

Always check `.copilot/conventions.md` before suggesting code changes.
This project has specific standards for:

- Module structure (see `.copilot/exemplars/powershell/golden.psm1`)
- Testing requirements (every function needs tests)
- Naming conventions (tersillimitude, verisimilitude)
