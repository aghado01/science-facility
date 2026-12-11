import path from "node:path";
import { ClientConfigProvider, ClientRegistry } from "../../src/client-integration/index.js";
import adapter from "../fixtures/client-integration/registry/valid/adapters/fake-client.json" with { type: "json" };

export const FIXTURE_ROOT = path.resolve(import.meta.dirname, "../fixtures/client-integration/registry");
export const VALID_ROOT = path.join(FIXTURE_ROOT, "valid");

export function validAdapter() {
  return structuredClone(adapter);
}

let snapshot;
export async function validRegistry() {
  snapshot ??= new ClientConfigProvider({ configRoot: VALID_ROOT }).load();
  const adapter = validAdapter();
  return { adapter, registry: new ClientRegistry(await snapshot, { adapterProfiles: [adapter] }) };
}
