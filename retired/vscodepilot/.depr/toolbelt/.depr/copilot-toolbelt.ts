// Minimal tool to read a window of JSONL
export async function readJsonlWindow<T = any>(filePath: string, skip = 0, take = 100): Promise<T[]> {
  const results: T[] = [];
  for await (const entry of streamJsonl<T>({ filePath, skip, take })) {
    results.push(entry);
  }
  return results;
}

// Minimal tool to get canonical JSON
export function canonicalJson(obj: any): string {
  return JsonUtils.toCanonical(obj);
}

// Minimal tool to merge two JSON objects
export function mergeJson(a: any, b: any): any {
  return JsonUtils.merge(a, b);
}



import { spawnSync } from "child_process";

export interface RgHit {
  file: string;
  line: number;
  column: number;
  text: string;
}

export function rgSearch(pattern: string, cwd: string, glob?: string, maxResults = 200): RgHit[] {
  const args = ["--json", "--line-number", "--column", "--no-heading"];
  if (glob) { args.push("--glob", glob); }
  args.push(pattern, ".");

  const { stdout, status, stderr } = spawnSync("rg", args, { cwd, encoding: "utf8" });

  if (status !== 0 && status !== 1) {
    throw new Error(`rg failed: ${stderr}`);
  }

  const hits: RgHit[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === "match") {
        const pathText = obj.data?.path?.text;
        const content = obj.data?.lines?.text ?? "";
        const lineNum = obj.data?.line_number ?? 0;
        for (const m of obj.data?.submatches ?? []) {
          hits.push({
            file: path.join(cwd, pathText),
            line: lineNum,
            column: m.start + 1,
            text: content.trim(),
          });
          if (hits.length >= maxResults) break;
        }
      }
    } catch { /* ignore malformed lines */ }
    if (hits.length >= maxResults) break;
  }
  return hits;
}

export function fdList(pattern: string, cwd: string, maxResults = 500): string[] {
  const { stdout, status, stderr } = spawnSync("fd", [pattern, "."], { cwd, encoding: "utf8" });
  if (status !== 0 && status !== 1) {
    throw new Error(`fd failed: ${stderr}`);
  }
  const files = stdout.split(/\r?\n/).filter(Boolean);
  return files.slice(0, maxResults).map(p => path.join(cwd, p));
}
