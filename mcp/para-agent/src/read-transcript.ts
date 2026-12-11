// Read-only adapter for a Nu console. Only metadata or a bounded excerpt can
// leave this process. Console expressions never enter the host or the MCP.
import { readFileSync } from "node:fs";
import { isWellFormedUnicode, sessionOf } from "./identity.js";
import { resolvePath } from "./mux.js";
import { TranscriptStore } from "./transcript.js";
import { recordMetadata, stepExcerpt } from "./transcript-views.ts";

async function read() {
  const { handle, xid, workspace, step, maxBytes, offset } = JSON.parse(readFileSync(0, "utf8"));
  if (!isWellFormedUnicode(handle) || !handle || handle !== handle.trim()
      || !isWellFormedUnicode(xid) || !xid) {
    throw new Error("Expected a canonical handle and exact exchange id.");
  }
  const workspaceRoot = resolvePath(workspace ?? process.env.PARA_WORKSPACE_ROOT ?? process.cwd());
  const store = await TranscriptStore.openReadOnly({ workspaceRoot, sessionId: sessionOf(handle) });
  try {
    const exchange = await store.select({ kind: "exchange", exchangeId: xid });
    if (!exchange) throw new Error("Mediation exchange not found.");
    if (step === undefined) return recordMetadata(exchange.records);
    const excerpt = await stepExcerpt(exchange, step, maxBytes, offset);
    if (!excerpt) throw new Error("Mediation step not found.");
    return excerpt;
  } finally {
    await store.close();
  }
}

try {
  process.stdout.write(JSON.stringify(await read()));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Transcript read failed.");
  process.exitCode = 1;
}
