import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import { resolveWorkspace } from "../client-integration/workspace.js";
import { ProcessNativeClient } from "../native-client.ts";
import { PersistedValidationError } from "../schema-validation.js";
import type { LedgerReader, Observation } from "./assembler.ts";
import { claudeArgs, claudeObservation, MODEL } from "./claude.ts";
import { failure, type Adapter } from "./protocol.ts";
import type { Acceptance } from "./records.ts";
import { route } from "./snapshot.ts";
import { check } from "./validation.ts";

const VERSION = "2.1.345";
export const PROFILE = `claude/${VERSION}/${MODEL}/xhigh/packet-v1`;

// The only fresh target this profile can address is derived from a writer-minted
// exchange. The ledger id binds it to the canonical workspace, even on a shared
// Claude installation. Never accept an imported conversation as an origin.
function freshId(a: Acceptance, store: string) {
  const hex = semanticSha256(["claude-origin-v1", store, a.ledger_id, a.exchange_id,
    a.binding.receiver, a.binding.profile_id]);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function checkOrigin(a: Acceptance, ledger: LedgerReader, store: string) {
  const requested = a.continuation;
  if (requested.mode !== "native_resume") return;
  const b = a.binding;
  const origin = ledger.rows().find((row): row is Acceptance =>
    row.record_type === "exchange_acceptance" && row.binding.receiver.session_id === b.receiver.session_id);
  const observed = origin && ledger.summary(origin.exchange_id);
  check(a.operation === "continue" && origin && origin.continuation.mode !== "native_resume" &&
    origin.native_lease_generation === origin.writer_generation &&
    origin.binding.assignment_id === b.assignment_id && origin.binding.profile_id === PROFILE &&
    origin.binding.application_id === "claude" && observed?.session_relation === origin.continuation.mode &&
    observed.status === "completed" && observed.native_stop_confirmed && observed.observed_model === MODEL &&
    observed.native?.store_id === store && requested.store_id === store &&
    observed.native.conversation_id === requested.conversation_id &&
    requested.conversation_id === freshId(origin, store),
    "RESUME_UNKNOWN", "Resume requires a confirmed origin in this assignment, profile and native store");
}

function ensureFolder(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  check(lstatSync(dir).isDirectory(), "UNSAFE_ROUTE", "Expected a private workspace directory");
}

/** Reading or recovering an assignment must work even when the CLI is offline. */
export function deferredClaudeProfile(root: string, executable: string): Adapter {
  let profile: ReturnType<typeof claudeProfile> | undefined;
  const get = () => profile ??= claudeProfile(root, executable);
  return {
    ready: intent => get().ready(intent),
    reserveNative: (acceptance, ledger) => get().reserveNative(acceptance, ledger),
    run: (acceptance, signal) => get().run(acceptance, signal),
  };
}

/** Explicit trusted host opt-in for the packet experiment. No v2 config or shell overrides. */
export function claudeProfile(root: string, executable: string) {
  check(process.platform === "win32" && isAbsolute(executable) && process.env.USERPROFILE,
    "UNSUPPORTED_PROFILE", "The qualified Claude packet profile requires a Windows host binding");
  const binary = realpathSync.native(executable);
  const env: Record<string, string> = {};
  for (const name of ["SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  const target = route(root);
  const workspace = { id: "packet-" + target.workspace_id, root: realpathSync.native(root) };
  const cwd = join(target.dir, "packet");
  const traces = join(target.dir, "traces");
  const store = semanticSha256(["claude-default-v1", realpathSync.native(process.env.USERPROFILE), cwd]);
  const client = new ProcessNativeClient();
  return {
    async ready(intent) {
      check(intent.binding.application_id === "claude" && intent.binding.profile_id === PROFILE &&
        intent.requested_model === MODEL, "UNSUPPORTED_PROFILE", "Unsupported packet profile or model");
      ensureFolder(cwd);
      ensureFolder(traces);
      // Windows lstat alone cannot rule out all reparse points. Apply the same
      // host directory checks as managed clients before invoking the CLI.
      await Promise.all(["packet", "traces"].map(name => {
        const location = { workspace, cwd: ".para-agent/v3/" + name, platform: process.platform };
        return resolveWorkspace(location);
      }));
      const probe = await client.run({ executable: binary, args: ["--version"], cwd, env, prompt: "", timeoutMs: 5000 });
      check(probe.ok && probe.stdout.toString("utf8").trim() === VERSION + " (Claude Code)",
        "CLAUDE_VERSION", "Claude CLI version was not qualified for packet persistence");
    },
    reserveNative(a, ledger) {
      check(a.ledger_id === target.ledger_id, "WORKSPACE_MISMATCH", "Profile is bound to a different workspace");
      checkOrigin(a, ledger, store);
    },
    async run(a, signal) {
      const expectedSession = a.continuation.mode === "native_resume"
        ? a.continuation.conversation_id : freshId(a, store);
      const executionId = randomUUID();
      const result = await client.run({ executable: binary, args: claudeArgs(a, expectedSession),
        cwd, env, signal, prompt: a.prompt.text, timeoutMs: a.deadline_ms ?? 180_000 });
      const relativeRef = "traces/" + executionId + ".jsonl";
      const stdout = result.stdout;
      const emittedAt = result.prompt.writeCompletedAt;
      const endedAt = new Date(result.timing.endedAt).toISOString();
      // A failed parse must not discard the capture or manufacture a reply.
      const failed = (code: string, status: "failed" | "interrupted" | "timeout" = "failed"): Observation => {
        const o = failure(a, code, status);
        o.execution_generation = executionId;
        o.native_stop_confirmed = result.termination.closed === true;
        if (emittedAt) o.delivery.events.push({ stage: "adapter_emitted", observed_at: emittedAt,
          evidence: { kind: "adapter_receipt", ref: a.prompt.sha256 } });
        o.trace = { complete: false, omissions: [{ code, detail: "No verified terminal projection." }],
          raw: { relative_ref: relativeRef, bytes: stdout.length,
            sha256: createHash("sha256").update(stdout).digest("hex"),
            frame_count: stdout.toString("utf8").split("\n").filter(Boolean).length } };
        return o;
      };
      try {
        writeFileSync(join(target.dir, relativeRef), stdout, { flag: "wx", mode: 0o600, flush: true });
      } catch {
        const o = failed("TRACE_WRITE_FAILURE");
        delete o.trace.raw;
        return o;
      }
      if (result.outcome === "timeout" || signal.reason?.code === "EXECUTION_TIMEOUT")
        return failed("EXECUTION_TIMEOUT", "timeout");
      if (result.outcome === "cancelled") return failed("CANCELLED", "interrupted");
      if (!result.ok || !result.termination.closed || result.output.truncated || !emittedAt)
        return failed("CLAUDE_EXECUTION_FAILED");
      try {
        return claudeObservation(a, { stdout, relativeRef, expectedSession, storeId: store,
          emittedAt, endedAt, executionId });
      } catch (error) {
        return failed(error instanceof PersistedValidationError ? error.code : "CLAUDE_OUTPUT_INVALID");
      }
    },
  } satisfies Adapter;
}
