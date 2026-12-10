import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

test("module selection distinguishes the local graph, ancestor packages and ordered NODE_PATH entries", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "para modules "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = path.join(root, "app");
  const source = path.join(app, "src", "node-modules.ts");
  await mkdir(path.dirname(source), { recursive: true });
  await copyFile(new URL("../src/node-modules.ts", import.meta.url), source);
  await writeFile(path.join(app, "package.json"), '{"type":"module"}');

  const local = path.join(app, "deps", "node_modules");
  const ancestor = path.join(root, "node_modules");
  const shared = [path.join(root, "first shared"), path.join(root, "second shared")];
  const name = "@para-test/runtime-selection";
  async function install(directory, label) {
    const pkg = path.join(directory, name);
    await mkdir(pkg, { recursive: true });
    await writeFile(path.join(pkg, "package.json"), JSON.stringify({ name, exports: { "./label": "./actual.cjs" } }));
    await writeFile(path.join(pkg, "actual.cjs"), `module.exports = ${JSON.stringify(label)};`);
  }
  function probe(mode) {
    const program = `import { requireDependency } from ${JSON.stringify(pathToFileURL(source).href)};
      console.log(requireDependency("${name}/label"));`;
    return spawnSync(process.execPath, ["--input-type=module", "-e", program], {
      env: { ...process.env, PARA_NODE_MODULES: mode, NODE_PATH: shared.join(path.delimiter) },
      cwd: root,
      encoding: "utf8",
    });
  }
  function expectLabel(mode, expected) {
    const result = probe(mode);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }

  await install(local, "local");
  await install(shared[0], "first");
  await install(shared[1], "second");
  expectLabel("", "local");
  expectLabel("system", "first");
  await install(ancestor, "ancestor");
  expectLabel("system", "ancestor");
  expectLabel("local", "local");

  await rm(path.join(local, name), { recursive: true });
  const missing = probe("local");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /Missing local dependency/);
  const invalid = probe("typo");
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /PARA_NODE_MODULES must be/);
});
