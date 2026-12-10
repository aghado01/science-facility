/**
 * Package-default client-integration configuration loader.
 *
 * Package-owned integration profiles and session profiles live under
 * `config/clients/`. Host bindings are host-local and optional: when
 * `hostBindingsDir` is supplied, bindings are loaded from disk; otherwise
 * callers may pass explicit `hostBindings` (for tests or local startup).
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import { ClientConfigProvider } from "./config-provider.js";
import { ClientRegistry } from "./registry.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT: string = path.resolve(HERE, "..", "..");
export const DEFAULT_CLIENTS_CONFIG_DIR: string = path.join(PACKAGE_ROOT, "config", "clients");
export const DEFAULT_INTEGRATIONS_DIR: string = path.join(DEFAULT_CLIENTS_CONFIG_DIR, "integrations");
export const DEFAULT_SESSION_PROFILES_DIR: string = path.join(DEFAULT_CLIENTS_CONFIG_DIR, "session-profiles");

export interface HostBindingTemplateOptions {
  readonly integrationId: string;
  readonly integrationRevision: string;
  readonly executablePath: string;
  readonly workspaceRoot: string;
  readonly workspaceId?: string;
  readonly expectedVersion?: string;
  readonly platform?: NodeJS.Platform;
  readonly promptFileRoot?: string;
  readonly policyCeiling?: Record<string, unknown>;
  readonly policyDefaults?: Record<string, unknown>;
}

export interface HostBindingRecord {
  readonly schema_version: 1;
  readonly id: string;
  readonly revision: string;
  readonly platform: string;
  readonly integration_id: string;
  readonly integration_revision: string;
  readonly executable: {
    readonly path: string;
    readonly expected_version?: string;
  };
  readonly runtime?: {
    readonly prompt_file_root?: string;
  };
  readonly policy: {
    readonly ceiling: Record<string, unknown>;
    readonly defaults: Record<string, unknown>;
  };
  readonly environment: {
    readonly sources: Record<string, { readonly kind: "process_env"; readonly name: string }>;
    readonly entries: readonly unknown[];
  };
  readonly workspaces: readonly [{ readonly id: string; readonly root: string }];
}

const DEFAULT_CONSTRAINED_POLICY: Readonly<Record<string, unknown>> = Object.freeze({
  access: "read",
  web: false,
  tools: [],
  sandbox: "read-only",
});

/** Build a schema-valid local host binding without hardcoding client-specific logic. */
export function createLocalHostBinding(options: HostBindingTemplateOptions): HostBindingRecord {
  const {
    integrationId,
    integrationRevision,
    executablePath,
    workspaceRoot,
    workspaceId = "default",
    expectedVersion,
    platform = process.platform,
    promptFileRoot,
    policyCeiling = DEFAULT_CONSTRAINED_POLICY,
    policyDefaults = DEFAULT_CONSTRAINED_POLICY,
  } = options;

  return {
    schema_version: 1,
    id: `${integrationId}-local`,
    revision: `${integrationId}-host-local-v1`,
    platform,
    integration_id: integrationId,
    integration_revision: integrationRevision,
    executable: {
      path: executablePath,
      ...(expectedVersion !== undefined ? { expected_version: expectedVersion } : {}),
    },
    ...(promptFileRoot !== undefined ? { runtime: { prompt_file_root: promptFileRoot } } : {}),
    policy: {
      ceiling: structuredClone(policyCeiling),
      defaults: structuredClone(policyDefaults),
    },
    environment: {
      sources: {},
      entries: [],
    },
    workspaces: [{ id: workspaceId, root: path.resolve(workspaceRoot) }],
  };
}

export interface LoadClientRegistryOptions {
  readonly adapterProfiles: readonly Record<string, unknown>[];
  readonly integrationsDir?: string;
  readonly sessionProfilesDir?: string;
  readonly hostBindingsDir?: string;
  readonly fallbackHostBindings?: readonly HostBindingRecord[];
}

/**
 * Load a validated immutable configuration snapshot and construct a
 * `ClientRegistry` joined against verified adapter profiles.
 */
export async function loadClientRegistry(options: LoadClientRegistryOptions): Promise<{
  provider: ClientConfigProvider;
  snapshot: Record<string, unknown>;
  registry: ClientRegistry;
}> {
  const {
    adapterProfiles,
    integrationsDir = DEFAULT_INTEGRATIONS_DIR,
    sessionProfilesDir = DEFAULT_SESSION_PROFILES_DIR,
    hostBindingsDir,
    fallbackHostBindings,
  } = options;

  const provider = new ClientConfigProvider({
    integrationsDir,
    sessionProfilesDir,
    ...(hostBindingsDir ? { hostBindingsDir } : {}),
  });

  let snapshot = await provider.load();
  if (
    !hostBindingsDir
    && Array.isArray(fallbackHostBindings)
    && fallbackHostBindings.length > 0
  ) {
    snapshot = await provider.replace({
      integrations: snapshot.integrations,
      hostBindings: [...fallbackHostBindings] as never[],
      sessionProfiles: snapshot.session_profiles,
    });
  }

  const verifiedAdapters = adapterProfiles.filter(
    (profile) => (profile?.verification as { status?: string } | undefined)?.status === "verified",
  );
  const registry = new ClientRegistry(snapshot, { adapterProfiles: verifiedAdapters as never[] });
  return { provider, snapshot, registry };
}
