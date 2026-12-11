import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { AdapterEngine } from "../src/adapters.js";
import {
  compileClientEnvironment,
  compileClientPolicy,
  compileInvocationRecipe,
  finalizeInvocationDescriptor,
  finalizeInvocationPlan,
  resolveWorkspace,
} from "../src/client-integration/index.js";
import {
  createLocalHostBinding,
  loadClientRegistry,
} from "../src/client-integration/default-config.ts";
import {
  materializePromptCarrier,
  preparePromptCarrier,
} from "../src/client-integration/carrier.js";

/**
 * P18: Golden plans stay deterministic across machines by injecting synthetic
 * readiness facts rather than running host-installed CLIs during bounded tests.
 */
function syntheticReadiness(integrationRevision, observedVersion, workingDirectoryId) {
  return {
    executable: {
      state: "passed",
      evidence_kind: "host_binding",
      integration_revision: integrationRevision,
      available: true,
    },
    version: {
      state: "passed",
      evidence_kind: "cli_probe",
      integration_revision: integrationRevision,
      version: observedVersion,
    },
    configuration: {
      state: "not_applicable",
      evidence_kind: "profile_declaration",
      integration_revision: integrationRevision,
    },
    authentication: {
      state: "unknown",
      evidence_kind: "profile_declaration",
      integration_revision: integrationRevision,
    },
    capabilities: {
      state: "not_applicable",
      evidence_kind: "profile_declaration",
      integration_revision: integrationRevision,
    },
    environment_sources: {
      state: "passed",
      evidence_kind: "environment_compiler",
      integration_revision: integrationRevision,
      required_count: 0,
      resolved_count: 0,
    },
    environment_exact: {
      state: "passed",
      evidence_kind: "environment_compiler",
      integration_revision: integrationRevision,
      exact: true,
    },
    workspace: {
      state: "passed",
      evidence_kind: "workspace_resolver",
      integration_revision: integrationRevision,
      working_directory_id: workingDirectoryId,
    },
    prompt_carrier: {
      state: "passed",
      evidence_kind: "carrier_check",
      integration_revision: integrationRevision,
      kind: "stdin_utf8",
    },
    backend: {
      state: "passed",
      evidence_kind: "backend_check",
      integration_revision: integrationRevision,
      kind: "process",
    },
  };
}

async function tempWorkspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "para-golden-plan-"));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

test("GOLDEN-PLANS: packaged clients resolve with explicit host bindings", async (t) => {
  const workspaceRoot = await tempWorkspace(t);
  const adapterEngine = await new AdapterEngine().init();

  const { registry } = await loadClientRegistry({
    adapterProfiles: adapterEngine.listProfiles(),
    fallbackHostBindings: [
      createLocalHostBinding({
        integrationId: "agy",
        integrationRevision: "agy-int-v1",
        executablePath: "D:\\tools\\agy.exe",
        workspaceRoot,
      }),
      createLocalHostBinding({
        integrationId: "claude",
        integrationRevision: "claude-int-v1",
        executablePath: "D:\\tools\\claude.exe",
        workspaceRoot,
      }),
      createLocalHostBinding({
        integrationId: "codex",
        integrationRevision: "codex-int-v1",
        executablePath: "D:\\tools\\codex.exe",
        workspaceRoot,
      }),
    ],
  });

  const agy = registry.resolve({ application: "agy", sessionProfile: "default" });
  assert.equal(agy.integration.adapter.profile_id, adapterEngine.getAdapter("agy").profile_id);
  assert.equal(agy.modeProfile.carrier.kind, "stdin_utf8");

  // Claude golden plan
  const claudeResolved = registry.resolve({
    application: "claude",
    surface: "delegate",
    mode: "headless",
    sessionProfile: "default",
  });
  const claudeEnv = compileClientEnvironment({
    integrationEnvironment: claudeResolved.integration.environment,
    hostEnvironment: claudeResolved.hostBinding.environment,
    sessionEnvironment: claudeResolved.sessionProfile.environment,
    parentEnvironment: { PATH: "C:\\Windows\\System32", SECRET_NOT_DECLARED: "leaked" },
    platform: "win32",
  });
  assert.deepEqual(claudeEnv.private.environment, { PATH: "C:\\Windows\\System32" });
  const claudeWorkspace = await resolveWorkspace({
    workspace: claudeResolved.workspaceBinding,
    inspectReparse: () => "passed",
  });
  const claudePolicy = compileClientPolicy({
    integrationPolicy: claudeResolved.integration.policy,
    hostPolicy: claudeResolved.hostBinding.policy,
    sessionPolicy: claudeResolved.sessionProfile.policy,
  });
  const { recipe: claudeRecipe, descriptorBasis: claudeBasis } = compileInvocationRecipe({
    resolved: claudeResolved,
    environmentResult: claudeEnv,
    workspaceResult: claudeWorkspace,
    policyResult: claudePolicy,
  });
  const claudeDescriptor = finalizeInvocationDescriptor(
    claudeBasis,
    syntheticReadiness("claude-int-v1", "2.1.226", claudeWorkspace.descriptor.workspace.working_directory_id),
  );
  const claudePrepared = await preparePromptCarrier(claudeRecipe.carrier);
  const claudeCarrier = await materializePromptCarrier(claudePrepared, Buffer.from("Hello Claude", "utf8"));
  const claudePlan = finalizeInvocationPlan(claudeRecipe, {
    exchangeId: "xid-golden-claude",
    carrier: claudeCarrier,
  });

  assert.equal(claudePlan.executable, "D:\\tools\\claude.exe");
  assert.deepEqual(claudePlan.argv, [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    "plan",
    "--tools=",
    "--no-session-persistence",
    "--safe-mode",
  ]);
  assert.equal(claudeDescriptor.integration.id, "claude");
  assert.equal(claudeDescriptor.adapter.profile_id, "claude/2.1.226");
  assert.equal(claudeDescriptor.readiness.version.version, "2.1.226");

  // Codex golden plan
  const codexResolved = registry.resolve({
    application: "codex",
    surface: "delegate",
    mode: "headless",
    sessionProfile: "default",
  });
  const codexEnv = compileClientEnvironment({
    integrationEnvironment: codexResolved.integration.environment,
    hostEnvironment: codexResolved.hostBinding.environment,
    sessionEnvironment: codexResolved.sessionProfile.environment,
    parentEnvironment: { PATH: "C:\\Windows\\System32", SECRET_NOT_DECLARED: "leaked" },
    platform: "win32",
  });
  const codexWorkspace = await resolveWorkspace({
    workspace: codexResolved.workspaceBinding,
    inspectReparse: () => "passed",
  });
  const codexPolicy = compileClientPolicy({
    integrationPolicy: codexResolved.integration.policy,
    hostPolicy: codexResolved.hostBinding.policy,
    sessionPolicy: codexResolved.sessionProfile.policy,
  });
  const { recipe: codexRecipe, descriptorBasis: codexBasis } = compileInvocationRecipe({
    resolved: codexResolved,
    environmentResult: codexEnv,
    workspaceResult: codexWorkspace,
    policyResult: codexPolicy,
  });
  const codexDescriptor = finalizeInvocationDescriptor(
    codexBasis,
    syntheticReadiness("codex-int-v1", "0.147.0", codexWorkspace.descriptor.workspace.working_directory_id),
  );
  const codexPrepared = await preparePromptCarrier(codexRecipe.carrier);
  const codexCarrier = await materializePromptCarrier(codexPrepared, Buffer.from("Hello Codex", "utf8"));
  const codexPlan = finalizeInvocationPlan(codexRecipe, {
    exchangeId: "xid-golden-codex",
    carrier: codexCarrier,
  });

  assert.equal(codexPlan.executable, "D:\\tools\\codex.exe");
  assert.deepEqual(codexPlan.argv, [
    "exec",
    "-",
    "--json",
    "--sandbox",
    "read-only",
    "--ephemeral",
    "--ignore-rules",
  ]);
  assert.equal(codexDescriptor.integration.id, "codex");
  assert.equal(codexDescriptor.adapter.profile_id, "codex/0.147.0");
  assert.equal(codexDescriptor.readiness.version.version, "0.147.0");
});
