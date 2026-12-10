import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_ROOT = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(TEST_ROOT, "..");
const RECIPE_DIR = path.join(PACKAGE_ROOT, "brewery", "node");

/**
 * Two files are named package.json and they do different jobs.
 *
 * The one at the package root is the manifest. Node reads `type` and `main` by walking up from
 * each source file, so it has to be there and cannot move into brewery.
 *
 * The one in brewery/node is the dependency recipe: the single canonical npm project whose graph
 * is the union of everything para-agent needs from Node, materialized once into deps/node_modules.
 *
 * These tests keep the two sets of fields from creeping back into each other, which is what
 * happened before the split and what leaves two files disagreeing about the same facts.
 */

async function readJson(...segments) {
  return JSON.parse(await readFile(path.join(...segments), "utf8"));
}

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const RECIPE_MUST_NOT_HAVE = ["type", "main", "bin", "scripts"];
const MANIFEST_MUST_NOT_HAVE = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

function resolveNode(overrides) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (["node", "npm_node_execpath", "para_node_runtime", "path"].includes(key.toLowerCase())) delete env[key];
  }
  env.PATH = [path.dirname(process.execPath), process.env.PATH].join(path.delimiter);
  return spawnSync("pwsh", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
    "$ErrorActionPreference = 'Stop'; . ./brewery/node/runtime.ps1; Resolve-ParaNode",
  ], { cwd: PACKAGE_ROOT, env: { ...env, ...overrides }, encoding: "utf8" });
}

test("system Node selection honors npm executable precedence and PATH", () => {
  const missing = path.join(PACKAGE_ROOT, "missing-node-for-test");
  for (const overrides of [
    { NODE: process.execPath, npm_node_execpath: missing },
    { npm_node_execpath: process.execPath },
    {},
  ]) {
    const result = resolveNode({ PARA_NODE_RUNTIME: "system", ...overrides });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(path.normalize(result.stdout.trim()), path.normalize(process.execPath));
  }
  const invalid = resolveNode({ PARA_NODE_RUNTIME: "system", NODE: missing, npm_node_execpath: process.execPath });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /absolute executable path/);
  assert.notEqual(resolveNode({ PARA_NODE_RUNTIME: "typo" }).status, 0);
});

test("the default selects the pinned local distribution independently of npm and PATH", async () => {
  const { version, sha256 } = await readJson(RECIPE_DIR, "runtime.json");
  const os = process.platform === "win32" ? "win" : process.platform;
  const result = resolveNode({ NODE: "invalid-system-node" });
  if ((process.env.PARA_NODE_RUNTIME ?? "local").toLowerCase() === "local") {
    assert.equal(result.status, 0, result.stderr);
  }
  // A system-only installation can run this suite without restoring local Node.
  const shelf = path.join(PACKAGE_ROOT, "deps", "bin", "node");
  if (result.status === 0) {
    const selected = result.stdout.trim();
    const distribution = path.relative(shelf, selected).split(path.sep)[0];
    assert.ok(Object.keys(sha256).some(target => target.startsWith(os + "-") && distribution === `node-v${version}-${target}`));
  } else {
    assert.match(result.stderr, /Local Node .* is missing|No local Node distribution/);
  }
});

test("PACKAGE-LAYOUT: the root manifest declares the package and no dependencies", async () => {
  const manifest = await readJson(PACKAGE_ROOT, "package.json");

  assert.equal(manifest.type, "module", "Node resolves module type by walking up from each source file");
  assert.equal(typeof manifest.main, "string");
  assert.equal(manifest.bin["para-agent"], "scripts/para-agent.ps1");
  assert.equal(manifest.bin["para-agent-quarantine"], "scripts/para-agent-quarantine.ps1");

  for (const field of MANIFEST_MUST_NOT_HAVE) {
    assert.equal(manifest[field], undefined, `${field} belongs in the brewery recipe, not the manifest`);
  }
});

test("PACKAGE-LAYOUT: the brewery recipe declares pinned dependencies and no package fields", async () => {
  const recipe = await readJson(RECIPE_DIR, "package.json");
  const names = Object.keys(recipe.dependencies ?? {});

  assert.ok(names.length > 0, "the recipe is the only place dependencies are declared");

  for (const field of RECIPE_MUST_NOT_HAVE) {
    assert.equal(recipe[field], undefined, `${field} belongs in the root manifest, not the recipe`);
  }

  for (const name of names) {
    assert.match(
      recipe.dependencies[name],
      EXACT_VERSION,
      `${name} must be pinned to one exact version, not a range`,
    );
  }
});

test("PACKAGE-LAYOUT: Node dependencies are declared in exactly one place", async () => {
  // The dependency graph is pinned once for the whole package and consumers reach into it.
  // Nobody gets their own {tool}/node_modules: what one use case needs today is usually what
  // some later one needs too, and a second declaration is how the graph starts to fork.
  const skipDirectories = new Set(["node_modules", "deps", "build", ".git"]);
  const declarations = [];
  const nested = [];

  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" && directory !== PACKAGE_ROOT) nested.push(path.relative(PACKAGE_ROOT, full));
        if (skipDirectories.has(entry.name)) continue;
        await walk(full);
      } else if (entry.name === "package.json") {
        const parsed = JSON.parse(await readFile(full, "utf8"));
        if (parsed.dependencies || parsed.devDependencies) declarations.push(path.relative(PACKAGE_ROOT, full));
      }
    }
  }

  await walk(PACKAGE_ROOT);

  assert.deepEqual(nested, [], "a nested node_modules means something installed its own copy");
  assert.deepEqual(
    declarations.sort(),
    [path.join("brewery", "node", "package.json")],
    "every Node dependency belongs to the one canonical recipe",
  );
});

test("PACKAGE-LAYOUT: the lock is in step with the recipe beside it", async () => {
  const recipe = await readJson(RECIPE_DIR, "package.json");
  const lock = await readJson(RECIPE_DIR, "package-lock.json");
  const root = lock.packages[""];

  assert.equal(root.name, recipe.name, "npm ci refuses a lock whose root disagrees with its manifest");
  assert.deepEqual(root.dependencies, recipe.dependencies);

  // Every declared dependency resolved to something the lock actually records.
  for (const name of Object.keys(recipe.dependencies)) {
    const entry = lock.packages[`node_modules/${name}`];
    assert.ok(entry, `${name} is declared but absent from the lock`);
    assert.equal(entry.version, recipe.dependencies[name]);
  }
});
