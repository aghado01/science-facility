
import { spawnSync } from "child_process";
import * as path from "path";

export interface RgHit {
  file: string;
  line: number;
  column: number;
  text: string;
}

export interface RgSearchArgs {
  pattern: string;
  cwd: string;
  glob?: string;
  maxResults?: number;
}

/** Search code using ripgrep with JSON output and return structured hits. */
export function rgSearch(args: RgSearchArgs): RgHit[] {
  const { pattern, cwd, glob, maxResults = 200 } = args;

  const rgArgs = ["--json", "--line-number", "--column", "--no-heading"];
  if (glob) rgArgs.push("--glob", glob);
  rgArgs.push(pattern, ".");

  const { stdout, stderr, status } = spawnSync("rg", rgArgs, {
    cwd,
    encoding: "utf8",
  });

  if (status !== 0 && status !== 1) {
    throw new Error(`rg failed (status ${status}): ${stderr}`);
  }

  const hits: RgHit[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === "match") {
        const rel = obj.data?.path?.text;
        const content = obj.data?.lines?.text ?? "";
        const lineNum = obj.data?.line_number ?? 0;
        for (const m of obj.data?.submatches ?? []) {
          hits.push({
            file: path.join(cwd, rel),
            line: lineNum,
            column: m.start + 1,
            text: content.trim(),
          });
          if (hits.length >= maxResults) break;
        }
      }
    } catch {
      // ignore malformed JSON
    }
    if (hits.length >= maxResults) break;
  }

  return hits;
}

export interface FdListArgs {
  pattern: string;
  cwd: string;
  maxResults?: number;
}

/** List files matching a pattern using fd. */
export function fdList(args: FdListArgs): string[] {
  const { pattern, cwd, maxResults = 500 } = args;

  const { stdout, stderr, status } = spawnSync("fd", [pattern, "."], {
    cwd,
    encoding: "utf8",
  });

  if (status !== 0 && status !== 1) {
    throw new Error(`fd failed (status ${status}): ${stderr}`);
  }

  const files = stdout.split(/\r?\n/).filter(Boolean);
  return files.slice(0, maxResults).map((p) => path.join(cwd, p));

}


export interface JsonlStreamOptions {
  filePath: string;
  skip?: number;
  take?: number;
}

/** Read a small window of a JSONL file into memory (tool‑friendly). */
export async function readJsonlWindow<T = any>(
  options: JsonlStreamOptions
): Promise<T[]> {
  const { filePath, skip = 0, take = 100 } = options;

  const readline = await import("readline");
  const stream = fs.createReadStream(filePath, { encoding: "utf8" });
  const reader = readline.createInterface({ input: stream });

  const results: T[] = [];
  let index = 0;
  for await (const line of reader) {
    if (!line.trim()) continue;
    if (index++ < skip) continue;
    if (take > 0 && results.length >= take) break;

    try {
      results.push(JSON.parse(line) as T);
    } catch {
      // skip malformed entries
    }
  }

  reader.close();
  stream.close();
  return results;
}


export function canonicalJson(obj: unknown): string {
  const json = JSON.stringify(obj);
  const script = `
$obj = @'
${json}
'@ | ConvertFrom-Json
ConvertTo-CanonicalJson -InputObject $obj -Compress
`;
  const result = execJsoPowerShell<string>(script);
  if (!result.success || result.data === undefined) {
    throw new Error(`canonicalJson failed: ${result.error}`);
  }
  return result.data;
}

export function mergeJson(left: any, right: any): any {
  const leftJson = JSON.stringify(left);
  const rightJson = JSON.stringify(right);

  const script = `
$left = @'
${leftJson}
'@ | ConvertFrom-Json
$right = @'
${rightJson}
'@ | ConvertFrom-Json
Merge-JsonObjects -Left $left -Right $right | ConvertTo-Json -Compress -Depth 100
`;
  const result = execJsoPowerShell<any>(script);
  if (!result.success) {
    throw new Error(`mergeJson failed: ${result.error}`);
  }
  return result.data;
}


export function getPathHash(filePath: string): string {
  const script = `Get-PathHash -Path "${psEscape(filePath)}"`;
  const result = execJsoPowerShell<string>(script);
  if (!result.success || !result.data) {
    throw new Error(`getPathHash failed: ${result.error}`);
  }
  return result.data;
}

export function getContentHash(content: string): {
  hash: number;
  boundaries: number[];
  chunkCount: number;
} {
  const script = `
Get-ContentHash -Content "${psEscape(content)}" | ConvertTo-Json -Compress
`;
  const result = execJsoPowerShell<{ hash: number; boundaries: number[]; chunkCount: number }>(script);
  if (!result.success || !result.data) {
    throw new Error(`getContentHash failed: ${result.error}`);
  }
  return result.data;
}


export async function deduplicateJsonlTool(
  inputPath: string,
  outputPath: string,
  keyPath?: string,
  falsePositiveRate = 0.01
): Promise<{ originalRecords: number; deduplicatedRecords: number; duplicatesRemoved: number }> {
  const script = `
Import-Module "${path.join(__dirname, "../../shared/jso-utils/jso-scripts.psm1")}" -Force
Invoke-JsonlDeduplication -InputPath "${psEscape(inputPath)}" -OutputPath "${psEscape(outputPath)}" ${
    keyPath ? `-KeyPath "${psEscape(keyPath)}"` : ""
  } -FalsePositiveRate ${falsePositiveRate} | ConvertTo-Json -Compress
`;
  const result = execJsoPowerShell<{
    originalRecords: number;
    deduplicatedRecords: number;
    duplicatesRemoved: number;
  }>(script);

  if (!result.success || !result.data) {
    throw new Error(`deduplicateJsonlTool failed: ${result.error}`);
  }
  return result.data;
}
