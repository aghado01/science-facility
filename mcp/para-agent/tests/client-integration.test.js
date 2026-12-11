import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validRegistry } from "./support/client-registry.js";
import {
  compileClientEnvironment,
  assertEnvironmentBackend,
} from "../src/client-integration/environment.js";
import { compileClientPolicy } from "../src/client-integration/policy.js";
import {
  compileInvocationRecipe,
  finalizeInvocationDescriptor,
  finalizeInvocationPlan,
} from "../src/client-integration/invocation.js";
import {
  preparePromptCarrier,
  materializePromptCarrier,
} from "../src/client-integration/carrier.js";
import { resolveWorkspace } from "../src/client-integration/workspace.js";
import { runReadiness } from "../src/client-integration/readiness.js";

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

test("CLIENT-INTEGRATION-PIPELINE: fake delegate resolution compiles immutable plan and safe descriptor", async () => {
  const { registry } = await validRegistry();
  const resolved = registry.resolve({ application: "fake-client", sessionProfile: "restricted" });

  const workspace = await resolveWorkspace({
    workspace: resolved.hostBinding.workspaces[0],
    platform: "win32",
    fsOps: {
      lstat: async () => ({ isDirectory: () => true, isReparsePoint: () => false }),
      realpath: async (candidate) => candidate,
    },
  });

  const environment = compileClientEnvironment({
    integrationEnvironment: resolved.integration.environment,
    hostEnvironment: resolved.hostBinding.environment,
    sessionEnvironment: resolved.sessionProfile.environment,
    parentEnvironment: { PATH: "/tmp/fake-bin", PARA_FAKE_TOKEN: "private-token" },
    platform: "win32",
  });
  const envWithProof = assertEnvironmentBackend(environment, {
    backendKind: resolved.modeProfile.backend,
    exactIsolationProof: { state: "passed", backend_kind: "process", evidence_kind: "process_backend" },
  });
  const policy = compileClientPolicy({
    integrationPolicy: resolved.integration.policy,
    hostPolicy: resolved.hostBinding.policy,
    sessionPolicy: resolved.sessionProfile.policy,
  });

  const compiled = compileInvocationRecipe({
    resolved,
    environmentResult: envWithProof,
    workspaceResult: workspace,
    policyResult: policy,
  });

  const readiness = await runReadiness({
    integrationRevision: resolved.integration.revision,
    ...compiled.recipe.readiness,
    staticEvidence: {
      executable: {
        state: "passed",
        evidenceKind: "compiled_executable",
        facts: { available: true },
      },
      environment_exact: {
        state: "passed",
        evidenceKind: "compiled_environment",
        facts: { exact: true },
      },
      workspace: {
        state: "passed",
        evidenceKind: "resolved_workspace",
        facts: { working_directory_id: workspace.readiness_facts.workspace.working_directory_id },
      },
      prompt_carrier: {
        state: "passed",
        evidenceKind: "planned_carrier",
        facts: { kind: "stdin_utf8" },
      },
      backend: {
        state: "passed",
        evidenceKind: "profile_backend",
        facts: { kind: "process" },
      },
    },
    executor: ({ dimension }) => {
      if (dimension === "version") {
        return Promise.resolve({
          exitCode: 0,
          stdout: Buffer.from("1.0.0-fixture"),
          stderr: Buffer.alloc(0),
        });
      }
      return Promise.reject(new Error(`unexpected readiness probe ${dimension}`));
    },
  });

  const descriptor = finalizeInvocationDescriptor(compiled.descriptorBasis, readiness);
  const prepared = await preparePromptCarrier(compiled.recipe.carrier);
  const prompt = await materializePromptCarrier(prepared, "hello from para-agent");
  const plan = finalizeInvocationPlan(compiled.recipe, {
    exchangeId: "exchange-1",
    carrier: prompt,
  });

  assert.equal(Object.isFrozen(compiled.recipe), true);
  assert.equal(Object.isFrozen(plan), true);
  assert.equal(plan.exchange_id, "exchange-1");
  assert.deepEqual(Object.keys(plan.environment).sort(), ["FAKE_OPTIONAL", "FAKE_TOKEN", "PATH"].sort());
  assert.equal(plan.prompt.kind, "stdin_utf8");
  assert.equal(plan.backend.kind, "process");
  assert.equal(plan.prompt.sha256, sha256(Buffer.from("hello from para-agent")));
  assert.equal(prompt.readBytes().toString(), "hello from para-agent");

  assert.equal(descriptor.readiness.version.version, "1.0.0-fixture");
  assert.equal(descriptor.adapter.id, "para-agent.fake-client");
  assert.equal(descriptor.workspace.working_directory_id, workspace.descriptor.workspace.working_directory_id);
  assert.equal(Object.isFrozen(descriptor), true);

  const publicText = JSON.stringify(descriptor);
  assert.equal(publicText.includes(JSON.stringify(plan.executable)), false);
  assert.equal(publicText.includes("private-token"), false);
});
