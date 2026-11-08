# Cybernetic System Architecture

**Last Updated**: 2026-02-25
**Status**: Core modules implemented — bootstrap chain operational, event stream & Logger refactors pending
**Location**: `ps.core.bootstrap/cybernetics/`

---

## Bootstrap Chain

Every new terminal session follows this chain:

```
PowerShell $PROFILE (Microsoft.VSCode_profile.ps1)
  └─► Microsoft.PowerShell_profile.ps1
        └─► Resolves $env:PORTABLE_ROOT (N:\PortDenv or C:\Users\...\PortDenv)
        └─► Dot-sources VSCode.SmartProfileLoader.ps1
              ├─► Loads helpers (SmartProfileStartupUtils, SessionAliasesScoped)
              ├─► Dot-sources PrimaryEnvProfileNew.ps1 (base env — PATH, Python, Git, etc.)
              └─► If TERMINAL_USER=Copilot:
                    └─► Dot-sources VSCode.Copilot.Profile.ps1
                          ├─► Import CopilotSystemActivation.psm1 (helpers, instruction chain)
                          ├─► Import CyberneticConsole.psm1 (full console)
                          ├─► Start-CyberneticConsole (session, transcript, prompt)
                          ├─► Load instruction chain (.copilot/instructions/*.md)
                          └─► Set aliases (cstart, cstop, cstatus, capture)
```

VSCode terminal profiles (`settings.json`) inject `TERMINAL_USER=Copilot` for the "PowerShell (Shared)" profile, triggering the full cybernetic console. The "PowerShell (User)" profile omits this, so only the base env loads.

### Key Environment Variables

| Variable                | Set By                                | Purpose                          |
| ----------------------- | ------------------------------------- | -------------------------------- |
| `PORTABLE_ROOT`         | User-level env or profile auto-detect | Root of portable environment     |
| `COPILOT_CORE_PATH`     | VSCode settings.json                  | `ps.core.bootstrap/`             |
| `COPILOT_CORE_SRC_PATH` | VSCode settings.json                  | `ps.core.bootstrap/cybernetics/` |
| `COPILOT_GLOBAL_HOME`   | VSCode settings.json                  | `.copilot/`                      |
| `TERMINAL_USER`         | VSCode terminal profile env           | `Copilot` or `User`              |
| `SHARED_ENV_PROFILE`    | VSCode settings.json                  | `PrimaryEnvProfileNew.ps1`       |
| `TERMINAL_USER_PROFILE` | VSCode settings.json                  | `VSCode.Copilot.Profile.ps1`     |
| `PSHOME`                | VSCode settings.json                  | `Apps/PowerShell/7CP`            |

### File Locations

```
ps.core.bootstrap/
├── profiles/
│   ├── VSCode.SmartProfileLoader.ps1    # Entry point from $PROFILE
│   ├── PrimaryEnvProfileNew.ps1         # Base environment (PATH, tools, env vars)
│   ├── VSCode.Copilot.Profile.ps1       # Copilot-specific bootstrap
│   └── CopilotSystemActivation.psm1     # Helper functions for profile loading
├── cybernetics/
│   ├── CyberneticConsole.psm1           # "The Suit" — session, prompt, transcript, capture
│   ├── CyberneticSupervisor.psm1        # Session lifecycle, events, feedback
│   ├── CyberneticLogger.psm1            # JSONL event persistence
│   ├── CyberneticMemorySystem.psm1      # Three-tier memory (sequence/project/global)
│   ├── CyberneticAutomata.psm1          # Background execution, daemon
│   ├── CopilotObservation.psm1          # Observation schema (Superception)
│   ├── CopilotSupervision.psm1          # Circular behavior detection, oversight
│   ├── CopilotContextManagement.psm1    # Proactive guidance interceptor
│   └── templates/
│       └── PromptContext.ps1            # Prompt template
├── helpers/
│   ├── SmartProfileStartupUtils.ps1
│   ├── SessionAliasesScoped.ps1
│   ├── FunctionHandlingHelpers.ps1
│   └── PathHelpers.ps1
└── utils/                               # Standalone utility scripts
```

---

## Design Philosophy

The cybernetic system follows **"The Suit" metaphor** with clear ownership boundaries:

```
Console      = The Suit (Copilot's sensory/perceptual layer + display)
Supervisor   = Brain Stem (session lifecycle, headless capable)
Automata     = Autonomous Nervous System (background daemons, watchdog)
Supervision  = External Observer (checks, discipline, pattern detection)
Logger       = Memory Cortex (event persistence, JSONL + hashing)
Memory       = Long-term Storage (session continuity, three-tier addressing)
```

### Core Principles

1. **Clear Ownership**: Each module has a single, well-defined responsibility
2. **Headless Capable**: Supervisor/Logger/Memory work without Console
3. **Event-Driven**: All cross-module communication via session event stream
4. **No Circular Dependencies**: Strict unidirectional dependency flow
5. **Dumb Storage**: Logger has no domain logic, just persistence primitives
6. **Fail-Fast**: All imports use `$PSScriptRoot`-relative paths and throw immediately on missing dependencies

---

## Module Architecture

### Dependency Flow

```
ps.core.mathdig (hashing primitives)
    ↓
ps.core.jso-engine (JSONL utilities)
    ↓
CyberneticLogger.psm1 (event persistence)
    ↓
┌──────────────┬──────────────────┬──────────────────┬──────────────┐
│              │                  │                  │              │
│ Supervisor   │   Console        │  MemorySystem    │  Automata    │
│              │                  │                  │              │
└──────┬───────┴────────┬─────────┴────────┬─────────┴──────┬───────┘
       │                │                  │                │
       └────────────────┴──────────────────┴────────────────┘
                              │
                     CopilotSupervision
                     (called by all)
```

**Key Rule**: No circular dependencies. Dependencies flow downward only.

### Current Import Chain (CyberneticConsole.psm1)

```powershell
# CyberneticConsole.psm1 loads:
. $PSScriptRoot/templates/PromptContext.ps1    # fail-fast if missing
Import-Module $PSScriptRoot/CyberneticLogger.psm1  # fail-fast

# CyberneticMemorySystem.psm1 defines the Cybernetics orchestrator class
# which composes: CyberneticSession + CyberneticConsole + CyberneticFeedback
```

---

## Module Details

### CyberneticConsole.psm1 — "The Suit"

**Purpose**: Copilot's sensory/perceptual layer plus display
**Global State**: `$Global:CyberneticConsoleState` (a `[Cybernetics]` instance)

**Classes**:

- `CyberneticConsole` — Prompt customization, transcript capture

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Start-CyberneticConsole` | Initialize session, transcript, prompt |
| `Stop-CyberneticConsole` | Shutdown, restore prompt, clear state |
| `Get-CyberneticStatus` | Session status, uptime, hook counts |
| `Get-CopilotContext` | Retrieve .copilot context (injections, memory, dumps) |
| `Get-CyberneticDumpPath` | Resolve the canonical JSONL dump path for the current day |
| `Get-CyberneticDumpInfo` | Inspect dump existence, size, and alternate compatible paths |
| `Read-CyberneticConsoleDump` | Read JSONL dump records from artifact storage |
| `Get-CyberneticRecentConsoleRecords` | Return recent console records from the dump stream |
| `Get-CyberneticLastCommand` | Return the latest command/output pair from dump artifacts |
| `Get-CyberneticErrorCommands` | Return recent command records with non-zero exit codes |
| `Show-CopilotSequence` | Display sequence instructions |
| `Show-CopilotInstructions` | Display loaded instructions |
| `Invoke-CapturedCommand` | Execute and capture command output |
| `Test-CommandForErrors` | Analyze command output for errors |

**Aliases**: `clog`, `cseq`, `cws`, `cinst`, `capture`

---

### CyberneticSupervisor.psm1 — Brain Stem

**Purpose**: Session lifecycle management, event recording, feedback buffer
**Global State**: `$Global:CyberneticSession` (set by `Start-CyberneticSession`)

**Classes**:

- `CyberneticSession` — Session state, directory management, event recording, dispose pattern
- `CyberneticFeedback` — Push/Flush event buffer

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Get-CyberneticSession` | Get active session (throws if none) |
| `Add-CyberneticEvent` | Record event in session log |
| `Get-SessionStats` | Session statistics |
| `Get-SessionHistory` | Recent session events |
| `Write-CyberneticFeedback` | Push feedback event |
| `Test-SessionHealth` | Session health check |

**Aliases**: `qstats`, `qhist`, `qevent`, `qfeedback`, `qhealth`

---

### CyberneticLogger.psm1 — Memory Cortex

**Purpose**: JSONL event persistence across session/sequence/project/global tiers

**Classes**:

- `CyberneticLogger` — Log directory management, session/sequence/project/global JSONL writing

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Write-CopilotSessionLog` | Log events to session JSONL (alias: `clog`) |
| `Write-CopilotSequenceLog` | Log multi-step sequence execution |

**Storage Layout**:

```
.copilot/logs/
├── session/       # Per-day session JSONL
├── sequences/     # Per-sequence execution logs
└── project/       # Cross-session project events
$COPILOT_GLOBAL_HOME/cybernetic-interface/logs/
└── {category}/    # Global cross-project archive
```

**Current State**: Basic class with `LogSession`, `LogSequenceStep`, `LogProjectEvent`, `ArchiveToGlobal`. Pending refactor to event stream pattern with `Set/Get/Reset-CyberneticLogContext`, `Add-CyberneticEvent` as primary entry point.

---

### CyberneticMemorySystem.psm1 — Long-term Storage

**Purpose**: Three-tier memory (sequence/project/global) with content-hashed JSONL entries

**Classes**:

- `CyberneticMemorySystem` — SHA256 content hashing, write to sequence/project/global tiers
- `Cybernetics` — **Orchestrator** that composes Session + Console + Feedback into a unified lifecycle

**Key**: The `Cybernetics` class is what `Start-CyberneticConsole` instantiates as `$Global:CyberneticConsoleState`. It calls `Initialize()` to create the session, install the prompt, start transcript capture, and instantiate feedback.

---

### CyberneticAutomata.psm1 — Autonomous Nervous System

**Purpose**: Background command execution plus reusable job artifact/state primitives

**Classes**:

- `CyberneticDaemon` — Tracks background commands, execution log, discipline reporting

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Get-CyberneticJobRoot` | Resolve the canonical temp root for cybernetic job artifacts |
| `Get-CyberneticJobPaths` | Compute signal/result/cancel/store paths for a job |
| `Get-CyberneticJobStatus` | Inspect job state from signal and result artifacts |
| `Read-CyberneticJobResults` | Read JSONL result artifacts for a completed job |
| `Request-CyberneticJobCancellation` | Emit a cancellation signal artifact |
| `Clear-CyberneticJobArtifacts` | Delete signal/result/cancel artifacts for a job |
| `Write-CyberneticJobStoreRecord` | Upsert a job metadata record into `jobs.jsonl` |
| `Read-CyberneticJobStore` | Read persisted job metadata from `jobs.jsonl` |
| `Compress-CyberneticJobStore` | Compact old terminal job records from the store |
| `Remove-CyberneticStaleJobArtifacts` | Clean stale job artifacts older than a retention window |
| `Clear-CyberneticJobStore` | Delete the persisted `jobs.jsonl` job ledger |
| `Invoke-BackgroundCommand` | Run command in background with tracking |
| `Confirm-BackgroundArtifacts` | Verify command produced expected output |
| `Test-CopilotPriming` | Check priming state |

**Aliases**: `bgcmd`, `bgconfirm`, `tsprim`
**Global State**: `$global:CyberneticDaemon`

---

### CopilotObservation.psm1 — Superception

**Purpose**: Structured observation schema for console/file/git/test/error events

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `New-ConsoleObservation` | Structure console interaction |
| `New-FileObservation` | Structure file change |
| `New-GitObservation` | Structure git operation |
| `New-TestObservation` | Structure test result |
| `New-ErrorObservation` | Structure error event |
| `ConvertTo-ObservationLog` | Serialize observation to log format |
| `Get-ObservationTokenCount` | Estimate token usage |

---

### CopilotSupervision.psm1 — External Observer

**Purpose**: Circular behavior detection, pattern monitoring, adherence checks

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Initialize-MetacognitiveOversight` | Set up monitoring state |
| `Register-FileModification` | Track file changes for pattern detection |
| `Test-CircularBehavior` | Detect repetitive action patterns |
| `Invoke-SupervisionAlert` | Raise supervision alert |
| `Get-SupervisionReport` | Get current oversight report |

---

### CopilotContextManagement.psm1 — Proactive Guidance

**Purpose**: Intercept tool calls and provide preemptive discipline guidance

**Classes**:

- `ProactiveGuidanceInterceptor` — Pattern-based violation detection

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Invoke-ProactiveGuidanceCheck` | Check for protocol violations before execution |
| `Test-ProactiveGuidance` | Demo/test the interceptor |

---

### CopilotSystemActivation.psm1 (profiles/)

**Purpose**: Profile loading helpers — conditional execution, instruction chain, workspace context, status reporting

**Exported Functions**:
| Function | Purpose |
|----------|---------|
| `Invoke-IfCommandExists` | Conditional command invocation |
| `Test-CommandExists` | Check command availability |
| `Test-ModuleLoaded` | Check module load state |
| `Import-InstructionChain` | Load hierarchical instruction docs |
| `New-WorkspaceContext` | Create workspace context with git info |
| `Show-ProfileStatus` | Display formatted load report |
| `Show-RSVPStatus` | Display RSVP status if available |
| `Initialize-CopilotSystems` | Initialize all systems with graceful degradation |
| `Get-ProfileLoadResults` | Check which systems loaded |

---

## Control Flow

### Normal Startup (Copilot Terminal)

```
1. SmartProfileLoader runs
2. PrimaryEnvProfileNew.ps1 sets up PATH, tools, env vars
3. VSCode.Copilot.Profile.ps1:
   a. Import CopilotSystemActivation.psm1
   b. Create WorkspaceContext (git info, paths)
   c. Import CyberneticConsole.psm1 (which imports Logger, PromptContext)
   d. Start-CyberneticConsole:
      - Creates Cybernetics orchestrator
      - Cybernetics.Initialize():
        - Creates CyberneticSession (dirs, session ID)
        - Creates CyberneticConsole (prompt, transcript)
        - Installs custom prompt
        - Starts transcript capture
        - Creates CyberneticFeedback buffer
      - Sets $Global:CyberneticConsoleState
      - Sets $env:CYBERNETIC_CONSOLE_ACTIVE, $env:CYBERNETIC_SESSION_ID
   e. Load instruction chain (.copilot/instructions/*.md)
   f. Set global aliases
```

### Command Capture Flow

```
User runs: capture "git status"
  └─► Invoke-CapturedCommand
        ├─► Execute command
        ├─► Capture stdout/stderr
        ├─► Test-CommandForErrors (analyze output)
        └─► Return structured result
```

### Session Event Flow (Current)

```
Domain Logic (any module)
    │ Add-CyberneticEvent / Write-CyberneticFeedback
    ↓
CyberneticSession.RecordEvent() → .copilot/memory/session/*.jsonl
CyberneticFeedback.Push()       → in-memory buffer (flushed on demand)
```

---

## Module Ownership Rules

| Module          | Metaphor          | Responsibility                            | Must NOT Do                                  |
| --------------- | ----------------- | ----------------------------------------- | -------------------------------------------- |
| **Console**     | The Suit          | Sensory/perceptual layer, display         | Own session lifecycle, persist logs directly |
| **Supervisor**  | Brain Stem        | Session lifecycle, headless capable       | Know about Console/transcripts/UI            |
| **Automata**    | ANS               | Background daemons, watchdog              | Call UI directly, own session state          |
| **Supervision** | External Observer | Checks, discipline, pattern detection     | Have timers/state, know when to run          |
| **Logger**      | Memory Cortex     | Event persistence (JSONL)                 | Format output, compute stats, domain logic   |
| **Memory**      | Long-term Storage | Session continuity, three-tier addressing | Direct JSONL access (should use Logger)      |

### Decision Guide

1. **Does this need transcripts or UI?** → Console
2. **Is this about session lifecycle?** → Supervisor (must work headless)
3. **Is this a background worker?** → Automata
4. **Is this judging Copilot behavior?** → Supervision (pure checks)
5. **Is this persisting/querying logs?** → Logger (dumb storage)
6. **Is this about continuity?** → Memory (builds on Logger)
7. **Is this displaying to user?** → Console (calls Supervisor/Logger for data)

### Naming Conventions

| Prefix       | Module              | Semantics                       |
| ------------ | ------------------- | ------------------------------- |
| `Get-`       | Supervisor/Logger   | Return objects, no side effects |
| `Show-`      | Console             | Display to terminal             |
| `Write-*Log` | Logger              | Persist events                  |
| `Add-`       | Logger/Memory       | Append to event stream          |
| `Test-`      | Supervision         | Pure check function             |
| `Invoke-`    | Supervisor/Automata | Orchestration                   |

**Critical**: If a `Get-*` function prints to console or a `Write-*` function formats output, it's in the wrong module.

---

## Implementation Status

### ✅ Implemented

- [x] Bootstrap chain: `$PROFILE` → SmartProfileLoader → PrimaryEnvProfile → CopilotProfile
- [x] All profile paths use `$PSScriptRoot`-relative resolution (no `.suproot` references)
- [x] `CyberneticConsole.psm1` — full session lifecycle, prompt, transcript, capture
- [x] `CyberneticSupervisor.psm1` — session class, feedback buffer, event recording
- [x] `CyberneticLogger.psm1` — basic JSONL persistence (class-based)
- [x] `CyberneticMemorySystem.psm1` — three-tier memory + `Cybernetics` orchestrator
- [x] `CyberneticAutomata.psm1` — background execution, daemon, discipline
- [x] `CopilotObservation.psm1` — observation schema (Superception)
- [x] `CopilotSupervision.psm1` — circular behavior detection, oversight
- [x] `CopilotContextManagement.psm1` — proactive guidance interceptor
- [x] `CopilotSystemActivation.psm1` — profile helpers, instruction chain, workspace context
- [x] Instruction chain loading from `.copilot/instructions/`
- [x] All hashing uses `mathdig` / SHA256 (no MD5 fallbacks)
- [x] Fail-fast dependency loading in all modules

### 🔄 Pending Refactors

#### Logger Event Stream Migration (HIGH PRIORITY)

**Current**: Logger is a basic class with `LogSession`, `LogSequenceStep`, `LogProjectEvent`. Events also go through `CyberneticSession.RecordEvent()` and `CyberneticFeedback.Push()`.

**Target**: Logger becomes the single event stream entry point via `Add-CyberneticEvent`. All modules emit events through Logger instead of direct JSONL writes or feedback buffer pushes.

**Tasks**:

- [ ] Add `Set/Get/Reset-CyberneticLogContext` (context management)
- [ ] Add `Write/Get-CyberneticLogEvent` (core JSONL operations with hash-based addressing)
- [ ] Promote `Add-CyberneticEvent` from Supervisor to Logger (or create Logger version)
- [ ] Add domain wrappers: `Write-SessionEvent`, `Write-SequenceEvent`, `Write-SupervisionResult`
- [ ] Add indexing: `New-CyberneticLogIndex`, `Find-CyberneticLogByHash`
- [ ] Remove all `$Global:CyberneticConsoleState.Feedback.Push()` calls
- [ ] Integrate with `ps.core.mathdig` for content hashing
- [ ] Integrate with `ps.core.jso-engine` for streaming JSONL

#### HashingClasses Refactor

**Current**: `CyberneticMemorySystem` uses inline `[SHA256]::Create()` for content hashing.

**Target**: Use `ps.core.mathdig` primitives (`Get-Hash`, `Get-StreamHash`, `Get-BlockHashes`).

**Tasks**:

- [ ] Add orthogonal hash primitives to `ps.core.mathdig`
- [ ] Replace inline SHA256 in `CyberneticMemorySystem` with mathdig calls
- [ ] Add rolling hash / content boundary support for large log files

#### Supervision Orchestration

**Current**: `CopilotSupervision` has pattern detection. `CyberneticAutomata` has background execution. They don't currently integrate via hooks.

**Target**: Automata calls Supervision checks on timer; Supervisor calls them on hooks.

**Tasks**:

- [ ] Wire `Invoke-SupervisionSweep` in Automata to call Supervision checks
- [ ] Wire `Register-AssistantResponseHook` in Supervisor to call discipline checks
- [ ] All results emit through Logger event stream

### 📋 Future Work

- **Daemon-based session authority** — Replace file-based session descriptor with daemon process
- **Experiential memory & distillation** — Compress and summarize cross-session patterns
- **LSH/rolling hash similarity indexes** — Efficient similarity search across logs
- **Bloom filters for deduplication** — Fast duplicate detection in event stream
- **Reporting module split** — Separate `Get-*` (data) from `Show-*` (display) cleanly

---

## Related Projects

| Project                | Purpose                | Relationship                                  |
| ---------------------- | ---------------------- | --------------------------------------------- |
| `ps.core.mathdig`      | Hashing, LSH, metrics  | Provides hashing primitives for Logger/Memory |
| `ps.core.jso-engine`   | JSONL streaming engine | Provides JSONL read/write for Logger          |
| `ps.core.harness`      | Iteration harness      | Test/execution framework                      |
| `ps.core.reposnapshot` | Repository snapshots   | Workspace analysis utilities                  |
| `ps.core.pslinter`     | PowerShell linting     | Code quality checks                           |

---

## Migration Notes

### Completed Migrations

- **`.suproot` → `ps.core.bootstrap`**: All profile paths, env vars, and module imports updated
- **`suprimitives` → `mathdig`**: All hashing/compression utilities migrated
- **`CyberneticConsole-Lite` → `CyberneticConsole`**: Full console is now the only console
- **`Initialize-CyberneticConsole` → `Start-CyberneticConsole`**: Renamed for verb consistency
- **`Invoke-CaptureCommand` → `Invoke-CapturedCommand`**: Fixed typo in function name
- **`src/console/` → `ps.core.bootstrap/cybernetics/`**: All modules relocated
- **`$PROFILE` updated**: Points to `PowerShellCore/ps.core.bootstrap/profiles/VSCode.SmartProfileLoader.ps1`

### Preserved

- Aliases: `clog`, `cseq`, `cws`, `cinst`, `capture`, `bgcmd`, `bgconfirm`
- Session JSONL format
- Directory structure: `.copilot/logs/`, `.copilot/memory/`, `.copilot/context/`
- Core session lifecycle (Start/Stop/Get-CyberneticSession)

---

**Last Updated**: 2026-02-25
**Next Review**: After Logger event stream migration
