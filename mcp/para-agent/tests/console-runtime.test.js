import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import pin from "../brewery/node/runtime.json" with { type: "json" };
import { resolveNuBin } from "../src/mux.js";
import { commitScrutinyFixture } from "./support/scrutiny-fixture.js";

const pkg = path.resolve(import.meta.dirname, "..");

test("console resolver respects npm before PATH and rejects invalid selections", () => {
  const output = execFileSync(resolveNuBin(), ["-n", "--no-std-lib", "-c", `
    use brewery/node/runtime.nu resolve-para-node
    $env.PARA_NODE_RUNTIME = "SYSTEM"
    $env.PATH = []
    $env.NODE = ""
    let npm = resolve-para-node
    $env.PATH = [($env.npm_node_execpath | path dirname)]
    $env.npm_node_execpath = ""
    let fallback = resolve-para-node
    $env.NODE = "relative-node"
    let invalid = try { resolve-para-node } catch {|e| $e.msg }
    $env.PARA_NODE_RUNTIME = "typo"
    let mode = try { resolve-para-node } catch {|e| $e.msg }
    [$npm $fallback $invalid $mode] | to json --raw
  `], { cwd: pkg, encoding: "utf8", windowsHide: true, env: { ...process.env, npm_node_execpath: process.execPath } });
  const [npm, fallback, invalid, mode] = JSON.parse(output);
  assert.equal(npm, process.execPath);
  assert.equal(path.normalize(fallback), path.normalize(process.execPath));
  assert.match(invalid, /absolute executable path/);
  assert.match(mode, /PARA_NODE_RUNTIME must be/);
});

test("console open and excerpt use the selected reader executable without Node on PATH", async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "para runtime ")));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const handle = "runtime-test";
  const { receipt } = await commitScrutinyFixture(root, { handle, prompt: "runtime selection" });
  const observed = path.join(root, "reader.json");
  const observer = path.join(root, "observe.mjs");
  // Record the reader itself. A version probe or two identical Node versions cannot prove selection.
  await fs.writeFile(observer, `
    import { appendFileSync } from "node:fs";
    if (process.argv[1]?.endsWith("read-transcript.ts")) {
      appendFileSync(process.env.OBSERVED, JSON.stringify({ exe: process.execPath, modules: process.env.PARA_NODE_MODULES }) + "\\n");
    }
  `);
  const run = async (env, expected) => {
    await fs.rm(observed, { force: true });
    const output = execFileSync(resolveNuBin(), ["-n", "--no-std-lib", "-c", `
      use src/transcript.nu *
      $env.PATH = []
      if not (which node | is-empty) { error make {msg: "unexpected Node on PATH"} }
      let rows = transcript open $env.HANDLE $env.XID
      let page = transcript excerpt $env.HANDLE $env.XID 0 --bytes 7
      {first: $rows.0._type, text: $page.text} | to json --raw
    `], {
      cwd: pkg, encoding: "utf8", windowsHide: true, timeout: 30000,
      env: {
        ...process.env, PARA_WORKSPACE_ROOT: root, HANDLE: handle, XID: receipt.exchange_id,
        OBSERVED: observed, NODE_OPTIONS: "--import=" + pathToFileURL(observer).href,
        npm_node_execpath: path.join(root, "missing-node"), ...env,
      },
    });
    assert.deepEqual(JSON.parse(output), { first: "prompt", text: "runtime" });
    const launches = (await fs.readFile(observed, "utf8")).trimEnd().split("\n").map((row) => JSON.parse(row));
    assert.equal(launches.length, 2);
    for (const { exe, modules } of launches) {
      if (expected) assert.equal(await fs.realpath(exe), await fs.realpath(expected));
      else assert.ok(path.relative(path.join(pkg, "deps/bin/node"), exe).startsWith(`node-v${pin.version}-`), exe);
      assert.equal(modules, env.PARA_NODE_MODULES);
    }
  };

  const modules = process.env.PARA_NODE_MODULES || "local";
  const shared = {
    PARA_NODE_MODULES: "system",
    NODE_PATH: modules.toLowerCase() === "local" ? path.join(pkg, "deps", "node_modules") : process.env.NODE_PATH,
  };
  // System-only installations can run without a local Node distribution.
  if ((process.env.PARA_NODE_RUNTIME || "local").toLowerCase() === "local") {
    await run({ PARA_NODE_RUNTIME: "", NODE: path.join(root, "invalid"), ...shared });
  }
  const external = path.join(root, path.basename(process.execPath));
  await fs.copyFile(process.execPath, external);
  await run({ PARA_NODE_RUNTIME: "system", NODE: external, PARA_NODE_MODULES: modules }, external);
});
