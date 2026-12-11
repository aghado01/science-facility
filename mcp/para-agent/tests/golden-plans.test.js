import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AdapterEngine } from "../src/adapters.js";
import {
  compileClientEnvironment, compileClientPolicy, compileInvocationRecipe, finalizeInvocationPlan, resolveWorkspace,
} from "../src/client-integration/index.js";
import { createLocalHostBinding, loadClientRegistry } from "../src/client-integration/default-config.ts";
import { materializePromptCarrier, preparePromptCarrier } from "../src/client-integration/carrier.js";

const clients = [
  {
    id: "agy",
    argv: ["--output-format", "stream-json", "--sandbox", "--disable-slash-commands",
      '--settings={"toolPermission":"strict","agentMode":""}'],
  },
  {
    id: "claude",
    argv: ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "plan",
      "--tools=", "--no-session-persistence", "--safe-mode"],
  },
  {
    id: "codex",
    argv: ["exec", "-", "--json", "--sandbox", "read-only", "--ephemeral", "--ignore-rules"],
  },
];

let registry;
let workspaceRoot;
let workspaceResult;
before(async () => {
  workspaceRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "para-golden-plan-")));
  const adapters = await new AdapterEngine().init();
  ({ registry } = await loadClientRegistry({
    adapterProfiles: adapters.listProfiles(),
    fallbackHostBindings: clients.map(({ id }) => createLocalHostBinding({
      integrationId: id, integrationRevision: `${id}-int-v1`,
      executablePath: path.join(workspaceRoot, id), workspaceRoot,
    })),
  }));
  const { workspaceBinding } = registry.resolve({ application: clients[0].id, sessionProfile: "default" });
  workspaceResult = await resolveWorkspace({ workspace: workspaceBinding });
});
after(async () => {
  if (workspaceRoot) await fs.rm(workspaceRoot, { recursive: true, force: true });
});

for (const { id, argv } of clients) {
  test(`${id} compiles the packaged headless command with the bound environment and exact stdin`, async () => {
    const resolved = registry.resolve({ application: id, sessionProfile: "default" });
    const { integration, hostBinding, sessionProfile } = resolved;
    const environmentResult = compileClientEnvironment({
      integrationEnvironment: integration.environment, hostEnvironment: hostBinding.environment,
      sessionEnvironment: sessionProfile.environment, parentEnvironment: { PATH: workspaceRoot, UNDECLARED: "private" },
    });
    const policyResult = compileClientPolicy({
      integrationPolicy: integration.policy, hostPolicy: hostBinding.policy, sessionPolicy: sessionProfile.policy,
    });
    const { recipe } = compileInvocationRecipe({ resolved, environmentResult, workspaceResult, policyResult });
    const prompt = Buffer.from("  exact λ\r\n");
    const prepared = await preparePromptCarrier(recipe.carrier);
    const carrier = await materializePromptCarrier(prepared, prompt);
    const plan = finalizeInvocationPlan(recipe, { exchangeId: "xid-golden", carrier });

    assert.equal(plan.executable, path.join(workspaceRoot, id));
    assert.deepEqual(plan.argv, argv);
    assert.deepEqual(plan.environment, { PATH: workspaceRoot });
    assert.equal(plan.prompt.kind, "stdin_utf8");
    assert.deepEqual(plan.prompt.readBytes(), prompt);
  });
}
