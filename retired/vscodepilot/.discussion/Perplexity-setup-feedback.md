You’re right: in the current design, the running copy of `CyberneticConsole-Lite` is the one your PowerShell profile imports, not the one in the extension’s `lib/` folder, and the TypeScript side does **not** depend on its code at all.[1][2][3]

The only PowerShell module the extension calls directly is `jso-engine.psm1` (via `jso-blackbelt.ts`), and safe‑shell only depends on the **JSONL dump format** that your host console module writes, not on its implementation.[2][1]

### What is actually coupled to what

- `jso-blackbelt.ts` spawns `pwsh` and imports **`jso-engine.psm1`** from `lib/powershell` using a filesystem path; this is a direct dependency and needs the vendored copy.[3][2]
- `safe-shell.ts` never imports or locates `CyberneticConsole-Lite.psm1`; it just:
  - Sends text commands to whatever PowerShell terminal is active.[1]
  - Reads JSONL records from `.copilot/dumps/YYYY-MM-DD.jsonl` (or equivalent) that your host console module writes.[3][1]
- Nowhere in the TS snapshots is `CyberneticConsole-Lite` referenced by name; it only appears in the `lib` README as “this is the module that writes the dumps.”[1][3]

So bundling `CyberneticConsole-Lite.psm1` inside the VSIX is **optional** and can indeed be misleading if your real, canonical module lives elsewhere and evolves independently.

### What to change to “correct” this

Given your intent (“the version that runs is going to be the original source file outside of the extension”), the cleanest fix is:

#### 1. Treat `CyberneticConsole-Lite` as an external host dependency

- **Remove it from `lib/powershell`** (or move it to a `docs/` or `.depr/` folder if you want to keep a reference copy):
  ```powershell
  Remove-Item lib/powershell/CyberneticConsole-Lite.psm1
  ```
- Update `lib/README.md` to say:[3]
  - `jso-engine.psm1` and `hashing-primitives.psm1` are **vendored runtime dependencies** used by the extension.
  - `CyberneticConsole-Lite.psm1` is a **host-side module** that must be installed/imported by your PowerShell profile and is not shipped with the extension.

This aligns the VSIX contents with reality: only the modules the extension invokes are bundled.

#### 2. Make the contract with `safe-shell` explicit

Since `safe-shell` doesn’t call the module, just the dump files, tighten the contract in comments / docs:[1][3]

- Document that safe‑shell assumes a console system that:
  - Writes JSONL console records to a `%COPILOT_GLOBAL_HOME%/.copilot/dumps/YYYY-MM-DD.jsonl` file.
  - Uses the `ConsoleRecord` schema that `safe-shell` already parses (`type`, `timestamp`, `session`, `seq`, `command`, `output`, `exit_code`, hashes, etc.).
- State clearly that **how** those files are produced (your `CyberneticConsole-Lite` implementation) is external to the extension and may live in another repo.

No code change needed in `safe-shell.ts`—just comments/docs.

#### 3. Keep only `jso-engine` vendored and fix its path (you already did most of this)

- Ensure `jso-blackbelt.ts` points at the vendored engine relative to compiled JS:[2][3]
  ```typescript
  const modulePath = path.join(
    __dirname,
    "..",
    "..",
    "lib",
    "powershell",
    "jso-engine.psm1"
  );
  ```
- Confirm that `hashing-primitives.psm1` stays next to `jso-engine.psm1` and is imported via `$PSScriptRoot` inside `jso-engine.psm1`.[3]

This keeps the one **true** PS runtime dependency fully self‑contained inside the extension.

#### 4. Make sure your PowerShell profile imports the external console module

- In your PowerShell profile (the one used by VS Code’s terminal), ensure you still have something like:
  ```powershell
  Import-Module "C:\Path\To\CyberneticConsole-Lite.psm1" -Force
  Initialize-CyberneticConsole -Scope Global  # or your init function
  ```
- That profile governs the actual running version; the extension just expects the dump files to appear.

### Summary

- The build and TS types **do not depend** on `CyberneticConsole-Lite.psm1`; they only depend on `jso-engine.psm1` and the JSONL schema.[2][1][3]
- To “correct” things given your intent, remove `CyberneticConsole-Lite` from `lib/powershell`, update the README to mark it as an external host module, and keep only `jso-engine` (and its hashing helper) vendored and referenced from `jso-blackbelt`.[2][3]
- `safe-shell` stays exactly as‑is; its contract is with the dump format, not the module implementation.
