import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { MdnavEngine } from "../src/engine.ts";
import { DiscoverSchema } from "../src/types.ts";

const tempDirs: string[] = [];

function makeFixture(): { rootDir: string; workDir: string } {
  const base = mkdtempSync(join(tmpdir(), "mdnav-discover-recursive-"));
  tempDirs.push(base);

  const rootDir = join(base, "corpus");
  const subDir = join(rootDir, "temp");
  const workDir = join(base, "work");
  mkdirSync(subDir, { recursive: true });

  writeFileSync(join(rootDir, "ch1.md"), "# Chapter 1\n\nBody.\n", "utf8");
  writeFileSync(join(rootDir, "ch2.md"), "# Chapter 2\n\nBody.\n", "utf8");
  writeFileSync(join(subDir, "feedback.md"), "# Feedback\n\nTemp note.\n", "utf8");

  return { rootDir, workDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("discover recursive option", () => {
  it("leaves DiscoverSchema.recursive undefined when omitted so root and paths use their own defaults", () => {
    expect(DiscoverSchema.parse({ root: "/tmp/corpus" }).recursive).toBeUndefined();
    expect(DiscoverSchema.parse({ root: "/tmp/corpus", recursive: false }).recursive).toBe(false);
  });

  it("mounts root recursively by default but respects explicit recursive: false", async () => {
    const { rootDir, workDir } = makeFixture();

    const recursiveEngine = new MdnavEngine();
    const full = await recursiveEngine.discover([], {
      root: rootDir,
      workDir: join(workDir, "full"),
    });
    expect(full.docs.map((d) => d.relPath)).toEqual(["ch1.md", "ch2.md", "temp/feedback.md"]);

    const shallowEngine = new MdnavEngine();
    const shallow = await shallowEngine.discover([], {
      root: rootDir,
      recursive: false,
      workDir: join(workDir, "shallow"),
    });
    expect(shallow.docs.map((d) => d.relPath)).toEqual(["ch1.md", "ch2.md"]);
  });

  it("keeps paths shallow by default and recurses when recursive: true", async () => {
    const { rootDir, workDir } = makeFixture();

    const shallowEngine = new MdnavEngine();
    const shallow = await shallowEngine.discover([rootDir], {
      workDir: join(workDir, "paths-shallow"),
    });
    expect(shallow.docs).toHaveLength(2);

    const recursiveEngine = new MdnavEngine();
    const full = await recursiveEngine.discover([rootDir], {
      recursive: true,
      workDir: join(workDir, "paths-full"),
    });
    expect(full.docs).toHaveLength(3);
  });
});
