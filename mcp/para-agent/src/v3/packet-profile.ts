import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { resolveWorkspace } from "../client-integration/workspace.js";
import { ProcessNativeClient, type NativeDialog } from "../native-client.ts";
import { PersistedValidationError } from "../schema-validation.js";
import type { PacketRun } from "./packet-frames.ts";
import type { Observation } from "./assembler.ts";
import { failure, type Adapter } from "./protocol.ts";
import type { Acceptance } from "./records.ts";
import { route } from "./snapshot.ts";
import { check } from "./validation.ts";

interface PacketSpec {
  application: "claude" | "agy" | "codex";
  profile: string;
  model: string;
  directory: "packet" | "agy-packet" | "codex-packet";
  version: string;
  prepare(a: Acceptance, cwd: string): {
    args: string[];
    dialog?: NativeDialog & { trace(): Buffer };
    observe(run: PacketRun): Observation;
  };
}

function ensureFolder(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  check(lstatSync(dir).isDirectory(), "UNSAFE_ROUTE", "Expected a private workspace directory");
}

export function packetProfile(root: string, executable: string, spec: PacketSpec) {
  check(process.platform === "win32" && isAbsolute(executable) && process.env.USERPROFILE,
    "UNSUPPORTED_PROFILE", "The qualified packet profile requires a Windows host binding");
  const binary = realpathSync.native(executable);
  const env: Record<string, string> = {};
  const names = ["SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"];
  if (spec.application === "codex") names.push("PATH", "PATHEXT", "COMSPEC");
  for (const name of names) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  const target = route(root);
  const workspace = { id: "packet-" + target.workspace_id, root: realpathSync.native(root) };
  const cwd = join(target.dir, spec.directory);
  const traces = join(target.dir, "traces");
  const client = new ProcessNativeClient();
  return {
    async ready(intent) {
      check(intent.binding.application_id === spec.application && intent.binding.profile_id === spec.profile &&
        intent.requested_model === spec.model, "UNSUPPORTED_PROFILE", "Unsupported packet profile or model");
      ensureFolder(cwd);
      ensureFolder(traces);
      // Windows lstat alone cannot rule out all reparse points. Apply the same
      // host directory checks as managed clients before invoking the CLI.
      await Promise.all([spec.directory, "traces"].map(name => {
        const location = { workspace, cwd: ".para-agent/v3/" + name, platform: process.platform };
        return resolveWorkspace(location);
      }));
      const probe = await client.run({ executable: binary, args: ["--version"], cwd, env, prompt: "", timeoutMs: 5000 });
      check(probe.ok && probe.stdout.toString("utf8").trim() === spec.version,
        spec.application.toUpperCase() + "_VERSION", "CLI version was not qualified for packet persistence");
    },
    async run(a, signal) {
      const packet = spec.prepare(a, cwd);
      const executionId = randomUUID();
      // AssignmentService owns the optional deadline and signals cancellation.
      // Never install a second, implicit timer on a provider turn.
      const result = await client.run({ executable: binary, args: packet.args,
        ...(packet.dialog && { dialog: packet.dialog }),
        cwd, env, signal, prompt: a.prompt.text, timeoutMs: null });
      const relativeRef = "traces/" + executionId + ".jsonl";
      // An interactive protocol can carry account and configuration frames.
      // Only the adapter's selected evidence may enter a persisted trace.
      const stdout = packet.dialog ? packet.dialog.trace() : result.stdout;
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
      if (result.outcome === "callback_failed" && result.error?.code?.startsWith("CODEX_"))
        return failed(result.error.code);
      if (!result.ok || !result.termination.closed || result.output.truncated || !emittedAt)
        return failed(spec.application.toUpperCase() + "_EXECUTION_FAILED");
      try {
        return packet.observe({ stdout, relativeRef,
          emittedAt, endedAt, executionId });
      } catch (error) {
        return failed(error instanceof PersistedValidationError ? error.code : spec.application.toUpperCase() + "_OUTPUT_INVALID");
      }
    },
  } satisfies Adapter;
}
