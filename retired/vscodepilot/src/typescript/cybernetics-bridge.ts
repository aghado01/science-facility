import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

interface InvokeCyberneticsOptions {
  forceArray?: boolean;
}

const modulePathCache = new Map<string, string | null>();

function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

function getCandidateModulePaths(moduleFile: string): string[] {
  const candidates: string[] = [];
  const envRoots = [
    process.env.CYBERNETICS_ROOT,
    process.env.COPILOT_CORE_SRC_PATH,
    process.env.COPILOT_CORE_PATH,
  ].filter((value): value is string => Boolean(value));

  for (const root of envRoots) {
    candidates.push(path.join(root, moduleFile));
    candidates.push(path.join(root, "cybernetics", moduleFile));
  }

  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const folderPath = folder.uri.fsPath;
    candidates.push(path.join(folderPath, moduleFile));
    candidates.push(path.join(folderPath, "cybernetics", moduleFile));
    candidates.push(path.join(folderPath, "..", "cybernetics", moduleFile));
  }

  return Array.from(
    new Set(candidates.map((candidate) => path.resolve(candidate)))
  );
}

export function resolveCyberneticsModule(moduleFile: string): string | null {
  if (modulePathCache.has(moduleFile)) {
    return modulePathCache.get(moduleFile) ?? null;
  }

  const resolvedPath =
    getCandidateModulePaths(moduleFile).find((candidate) =>
      fs.existsSync(candidate)
    ) ?? null;

  modulePathCache.set(moduleFile, resolvedPath);
  return resolvedPath;
}

export function invokeCybernetics<T = unknown>(
  moduleFile: string,
  functionName: string,
  args: Record<string, unknown> = {},
  options: InvokeCyberneticsOptions = {}
): T | null {
  const modulePath = resolveCyberneticsModule(moduleFile);
  if (!modulePath) {
    return null;
  }

  const payload = Buffer.from(JSON.stringify(args), "utf8").toString("base64");
  const escapedModulePath = modulePath.replace(/'/g, "''");
  const escapedFunctionName = functionName.replace(/'/g, "''");
  const forceArrayScript = options.forceArray ? "$result = @($result)" : "";

  const script = `
$ErrorActionPreference = 'Stop'
$payloadJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${payload}'))
$parameters = if ([string]::IsNullOrWhiteSpace($payloadJson)) { @{} } else { $payloadJson | ConvertFrom-Json -AsHashtable }
$result = & {
    Import-Module '${escapedModulePath}' -Force -DisableNameChecking -ErrorAction Stop
    & '${escapedFunctionName}' @parameters
} 3>$null 4>$null 5>$null 6>$null
if ($null -eq $result) {
    return
}
${forceArrayScript}
$result | ConvertTo-Json -Depth 16 -Compress
  `.trim();

  try {
    const output = execFileSync(
      "pwsh",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShellCommand(script)],
      {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      }
    ).trim();

    if (!output) {
      return null;
    }

    return JSON.parse(output) as T;
  } catch (error) {
    console.warn(
      `[CyberneticsBridge] ${functionName} via ${moduleFile} failed:`,
      error
    );
    return null;
  }
}
