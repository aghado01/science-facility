Your extension is activating successfully, so this isn’t a “developer mode” or PowerShell setting issue; it’s almost certainly a mismatch between what your code registers and what your manifest contributes, or the wrong VS Code version API surface. The log line confirms your extension loads on onStartupFinished: “ExtensionService#\_doActivateExtension Aipithicus.vscodepilot-toolbelt … activationEvent: 'onStartupFinished'.” That means activate() ran, so tools not appearing in Chat settings usually boils down to manifest IDs, contribution point name, or API version alignment. [attached_file:20cc6cf4-d558-4822-a436-5f3b2a09f34d]

Do these targeted checks:

- Manifest contribution point name
  The tools UI reads from contributes.languageModelTools. If your package.json used an older placeholder like chatTools or omitted languageModelTools, the UI will not show anything, even if you call registerTool at runtime. Update to a manifest that defines languageModelTools for each tool id you register.[1]

- Match IDs exactly between manifest and registerTool
  If you register 'sendToInteractiveShell' in code, the package.json must contribute a tool with the same name field 'sendToInteractiveShell'. Any mismatch and it won’t list in the settings. In your newer manifest, ensure all tools you register (sendToInteractiveShell, readJsonlWindow, rgAdvancedSearch, fdAdvancedList, lintPowerShell) are present under languageModelTools.[1]

- VS Code version and typings
  Use a VS Code engine that includes the Language Model Tool API and @types/vscode matching it (e.g., ^1.105.0), then rebuild and reinstall. Older engines or mismatched @types can cause registerTool to no-op silently from the UI’s perspective. Your updated scaffolding should set "engines.vscode": "^1.105.0" and devDeps "@types/vscode": "^1.105.0".[1]

- Ensure activate() actually calls registerTool and no mocks remain
  If your extension still returns mock results and the import lines are commented, that’s fine, but registerTool must still be called with those tool ids. Open out/extension.js after build to verify the calls exist at runtime. Activation success in the log means activate() ran; if tools still don’t appear, it’s almost always the manifest contribution name/ids. [attached_file:20cc6cf4-d558-4822-a436-5f3b2a09f34d]

- No settings toggle required for PowerShell or developer flags
  The tools list is not gated by a PowerShell setting. The Git error “Git model not found” comes from the GitHub PR extension and is unrelated. Likewise Pylance diagnostics are unrelated. These don’t block Chat tools appearing. [attached_file:20cc6cf4-d558-4822-a436-5f3b2a09f34d]

Quick fix sequence:

1. Replace package.json with the version that uses contributes.languageModelTools and lists your five tools (ids exactly as in code). Then npm install, npm run compile, npm run package, and reinstall the vsix.[1]

2. Confirm your tsconfig.json compiles src → out and that extension.js exists under out and includes registerTool calls for those ids. If your tool IDs changed (e.g., rgSearch → rgAdvancedSearch), update both code and manifest to match.[2][1]

3. Reload Window and open Settings → Extensions → GitHub Copilot → Language Model Tools. Your tools should be listed for enable/disable. If not, open Developer Tools Console and search for errors during extension activation; the activation itself succeeded per the log, so you’re looking for manifest/schema or id mismatches. [attached_file:20cc6cf4-d558-4822-a436-5f3b2a09f34d]

[1](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/67fa2575-febf-4e85-aaa3-ca7bd31d130c/package.json)
[2](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/9aa89768-b77a-4941-8b70-9ac18ff72b1a/tsconfig.json)
