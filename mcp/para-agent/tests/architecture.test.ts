import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../src/", import.meta.url).href;

// Observe the modules Node actually resolves after erasing type imports.
// The manifest runs this suite in a fresh process, before any app imports.
test("v3 readers and assignment services stay independent of execution backends", async () => {
  const loaded = new Set<string>();
  const legacy = new Set([
    "client-integration/semantic-json.js", "client-integration/workspace.js",
    "conversation-gate.js", "schema-validation.js",
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (context.parentURL?.startsWith(src)) {
        const from = context.parentURL.slice(src.length);
        const to = result.url.startsWith(src) ? result.url.slice(src.length) : result.url;
        loaded.add(to);
        if (from.startsWith("v3/") && to.endsWith(".js")) {
          assert.ok(legacy.has(to), `Unchecked JavaScript dependency from ${from} to ${to}`);
        }
      }
      return result;
    },
  });
  try {
    await import("../src/v3/reconstruction.ts");
    await import("../src/transcript-export.ts");
    assert.ok(loaded.has("v3/snapshot.ts"), "reader graph was already cached");
    for (const target of ["node:sqlite", "v3/protocol.ts", "v3/store.ts", "v3/service.ts"]) {
      assert.ok(!loaded.has(target), `Reader loads writer or dispatch code: ${target}`);
    }
    await import("../src/v3/service.ts");
    assert.ok(loaded.has("v3/store.ts"));
    for (const target of [
      "node:child_process", "mux.js", "native-client.ts", "deps.ts", "index.js",
      "v3/claude-profile.ts", "v3/claude.ts", "v3/review.ts",
      "v3/agy-profile.ts", "v3/agy.ts", "v3/packet-profile.ts", "v3/packet-frames.ts",
      "v3/codex-profile.ts", "v3/codex.ts", "v3/packet-history.ts",
    ]) {
      assert.ok(!loaded.has(target), `Core depends on an execution or hosting detail: ${target}`);
    }
    // Exercise the remaining modules under the same direct-import check.
    for (const entry of readdirSync(new URL("v3/", src))) {
      if (!/\.[cm]?[jt]s$/.test(entry)) continue;
      assert.ok(entry.endsWith(".ts"), `New v3 code must be typechecked: ${entry}`);
      await import(new URL(`v3/${entry}`, src).href);
    }
  } finally {
    hooks.deregister();
  }
});
