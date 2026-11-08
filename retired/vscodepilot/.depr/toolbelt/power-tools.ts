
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
