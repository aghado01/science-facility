#!/usr/bin/env node
import { parseArgs } from "node:util";
import { exportTranscript } from "../src/transcript-export.ts";

const usage = "node scripts/export-transcript.mjs <workspace|rows.json|rows.jsonl> [--assignment ID] [--out file.md]";
try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { assignment: { type: "string" }, out: { type: "string" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) console.log(usage);
  else if (positionals.length !== 1 || values.out === "" || values.assignment === "") {
    console.error(usage);
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(exportTranscript(positionals[0], values.assignment, values.out)));
  }
} catch (error) {
  // Validation errors can contain private payloads.
  console.error(JSON.stringify({ error: error.code ?? "INVALID_REQUEST_OR_LEDGER" }));
  process.exitCode = 1;
}
