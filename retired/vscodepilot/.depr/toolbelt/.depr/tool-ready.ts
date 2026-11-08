// copilot-toolbelt.ts (expand slightly)

import { JsonUtils, streamJsonl } from '../toolbelt/jso-blackbelt';

// Minimal tool to read a window of JSONL
export async function readJsonlWindow<T = any>(
  filePath: string,
  skip = 0,
  take = 100
): Promise<T[]> {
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

// NEW: Minimal tool to find events by hash
export async function findEventsByHash(
  filePath: string,
  hash: string
): Promise<any[]> {
  // Use jso-belt primitives
  const allEvents = await readJsonlWindow(filePath, 0, 0); // 0 = no limit
  return allEvents.filter(e => e.hash === hash);
}

// NEW: Minimal tool to get recent supervision events
export async function getRecentSupervision(
  sessionLogPath: string,
  maxResults: number = 10
): Promise<any[]> {
  const events = await readJsonlWindow(sessionLogPath, 0, 100);
  return events
    .filter(e => e.kind === 'supervision')
    .slice(-maxResults);
}
