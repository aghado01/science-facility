import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import test from "node:test";
import { workspace } from "./support/assignment-fixture.js";
import { connectLive } from "./support/live-server.js";
import { exerciseTriad } from "./support/assignment-triad.js";

const binary = name => execFileSync("where.exe", [name + ".exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];

test("three CLI histories resume after restart and echo distinct peer excerpts",
  { skip: process.platform !== "win32" }, async t => {
    const root = process.env.PARA_TRIAD_WORKSPACE || workspace(t);
    if (process.env.PARA_TRIAD_WORKSPACE) mkdirSync(root);
    const env = { PARA_ASSIGNMENT_CLAUDE: binary("claude"), PARA_ASSIGNMENT_AGY: binary("agy"),
      PARA_ASSIGNMENT_CODEX: binary("codex"), PARA_ASSIGNMENT_RESUME: "codex,claude,agy",
      PARA_ASSIGNMENT_SENDER: process.env.PARA_ASSIGNMENT_SENDER || "test-host" };
    const evidence = await exerciseTriad(async offline => {
      const host = await connectLive("triad", root, offline ? { ...env,
        PARA_ASSIGNMENT_CLAUDE: "offline", PARA_ASSIGNMENT_AGY: "offline", PARA_ASSIGNMENT_CODEX: "offline" } : env);
      t.after(() => host.close());
      return host;
    });
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify(evidence));
  });
