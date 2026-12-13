// Local, read-only inspection for an operator with access to this workspace.
import { openInvestigation } from "../src/v3/reconstruction.ts";

const [root, json = '{"op":"list"}'] = process.argv.slice(2);
try {
  if (!root) throw new Error("Expected a workspace directory");
  const request = JSON.parse(json);
  const snapshot = openInvestigation(root);
  if (!snapshot) throw Object.assign(new Error("No published ledger"), { code: "UNAVAILABLE" });
  const { workspace_id, ledger_id, snapshot_id } = snapshot;
  console.log(JSON.stringify({ workspace_id, ledger_id, snapshot_id, result: snapshot.query(request) }));
} catch (error) {
  // Parser and validation error messages can contain excerpts of private rows.
  console.error(JSON.stringify({ error: error.code ?? "INVALID_REQUEST_OR_LEDGER" }));
  process.exitCode = 1;
}
