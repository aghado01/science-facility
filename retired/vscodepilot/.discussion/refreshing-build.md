# recompile ts

npm run compile

# rebuild vsix

npm run package

# uninstall old version of extension

code --uninstall-extension copilot-core.vscode-copilot-toolbelt
code --uninstall-extension vscode-copilot-toolbelt.vscode-copilot-toolbelt

# install new version of extension

code --install-extension ./cybernetic-copilot-vscode-extension-\*.vsix


npm install -g @vscode/vsce


ok the uninstall didnt work even though it was correctly vscode-copilot-toolbelt.vscode-copilot-toolbelt. i deleted teh folder so now i need the extensions index or whatever to forget it. is that 'cleanup extensions folder'?


After installing the VSIX, here's what needs to happen for the tools to show up in Chat:

1. **Install the VSIX** (you'll do this)
   ```powershell
   code --install-extension vscode-copilot-toolbelt-0.2.0.vsix
   ```

2. **Reload VS Code window** - Either:
   - Press `Ctrl+Shift+P` → "Developer: Reload Window"
   - Or close and reopen VS Code

3. **Check the extension activated** - Look in the Output panel:
   - Press `Ctrl+Shift+U` to open Output
   - Select "Log (Extension Host)" from the dropdown
   - Look for: `🚀 Copilot Toolbelt extension is now active!`
   - And: `✅ Registered 5 chat tools: ...`

4. **Open Copilot Chat settings**:
   - Open Copilot Chat panel
   - Look for the **tools/attachments icon** near the chat input (looks like a paperclip or @ symbol)
   - Click it and you should see your 5 tools listed
   - Toggle them ON

If the tools don't appear after reload, check:
- The extension appears in Extensions view (`Ctrl+Shift+X`) and is enabled
- No errors in the "Log (Extension Host)" output
- Your GitHub Copilot subscription is active

The key is that **`activationEvents: ["onStartupFinished"]`** in your package.json means it should activate automatically when VS Code starts.
