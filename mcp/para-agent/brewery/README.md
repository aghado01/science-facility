# brewery/

layout: `brewery/{package/tool/dependency}/**`

Recipes for everything para-agent depends on, first-party and third-party alike. A recipe says
**how to obtain or build** a dependency. It is tracked; what it produces is not.

Adapted from the `brewery` → `artifacts` → `packages` layout in `codex-scientiae`, localized to one
package. The three roles are the same; two of the names differ.

| Role | codex-scientiae | para-agent | Tracked? |
|---|---|---|---|
| Recipes for everything that ends up as a dependency | `brewery/{module}/` | `brewery/{tool}/` | **yes**, entirely |
| Disposable intermediates on the way from pins and recipes to payload | `artifacts/{module}/` | `build/{tool}/` | no — `README.md` only |
| Where executable dependencies live | `packages/{module}/` | `deps/bin/{tool}/`, `deps/node_modules/` | no — `README.md` only |

The pattern transfers directly; only two names change. codex-scientiae exercises it harder because
it mixes languages and mixes **first-party executables built from its own `src/`** (`doccer`,
`hdbscan` — C#) with **third-party toolchains** (`node`, `uv`). para-agent is the simpler case: no
first-party executables today, and its three shelves are all third-party. Nothing about the shape
changes if that stops being true — a first-party tool built from para-agent's `src/` would take the
same path, recipe in `brewery/{tool}/`, intermediates in `build/{tool}/`, payload released into
`deps/` under whatever shape its consumer expects.

## The rules

**A recipe holds the recipe, never the payload.** Pins, lockfiles, restore scripts, build scripts,
checksums. First-party source stays in `src/`; the recipe only says how to compile it.

**A dependency graph is pinned once for the whole package, and consumers reach into it.** There is
one canonical npm project — `brewery/node/` — and its graph is the union of everything para-agent
needs from the Node side. Nobody gets their own `{tool}/node_modules`.

The reason is not tidiness. What arrives as a dependency for one use case is usually a dependency
of some later thing that has not been built yet, and a second declaration is how one graph quietly
becomes two that drift. A consumer owns its own driver or adapter code — the thin layer that uses a
library — and does not own the library. Adding a dependency means adding it to the one recipe, not
starting a project beside your code.

Enforced by `tests/package-layout.test.js`, which fails on a second dependency declaration anywhere
in the package and on any nested `node_modules`.

**Working output goes to `build/`, never beside the source**, and every stage of one tool's work is
scoped under that tool — `build/{tool}/...`. One tool's entire working footprint is one deletable
directory. See [build/README.md](../build/README.md).

**Nothing is delivered from `build/`.** A payload other parts of para-agent actually consume is
released into `deps/`. The recipe owns that hand-off: stage under `build/{tool}/`, verify the
expected payload is present, and only then move it to its declared destination. Never point a
consumer at a path under `build/`.

**`deps/` is ignored in its entirety**, so a clean clone starts without it. Every shelf there must
therefore be reproducible from a recipe here. A shelf with no recipe is a liability, recorded below
until it has one.

**brewery and build are keyed by tool; `deps/` is keyed by how the thing is consumed.** One recipe
per dependency at `brewery/{tool}/`, its scratch at `build/{tool}/` — but the payload lands where
its consumer expects to find it, not where its recipe would have filed it. Executables go together
under `deps/bin/{tool}/`; the node graph goes to `deps/node_modules/` because that is the name
Node's resolver looks for. A recipe therefore **names its own destination** rather than deriving it
from its own directory name.

This is where para-agent departs from codex-scientiae on purpose. There, `packages/{module}/`
mirrors `brewery/{module}/` one-for-one and `Directory.Build.props` derives output paths from the
project's directory name. para-agent has few enough shelves that the mirror buys nothing, and its
consumers — `PARA_NU_BIN`, `PARA_MUX_BIN`, Node's own resolver — care about where a thing *is*, not
which recipe produced it.

## Recipes

| Shelf | Recipe | Payload | State |
|---|---|---|---|
| node | `brewery/node/` — runtime archive pins, npm lock, and restore script | `deps/bin/node/` and `deps/node_modules/` | **complete** |
| nu | [pin and restore script](nu/) | `deps/bin/nu/` | **complete** |
| mux | [Windows pin and restore script](mux/) | `deps/bin/mux/` | **complete** |

Run `pwsh -NoProfile -File ./brewery/restore.ps1` from the package root to restore the
selected dependencies together. See [install settings](../README.md#install) for overrides.

### node

`brewery/node/package.json` declares the dependencies para-agent chooses; `package-lock.json`
records the resolved graph. These are the *pins*. They are not the package manifest — that lives at
the package root as `package.json`, because Node reads `type` and `main` by walking up from each
source file and never reaches this directory. The two files are different jobs with the same name;
keep dependency edits here and manifest edits there.

`restore-node.ps1` selects the executable using `PARA_NODE_RUNTIME`. It then checks runtime imports if `PARA_NODE_MODULES=system`, or installs the local graph with the following steps. See [package install settings](../README.md#install).

1. Stage copies of `package.json` and `package-lock.json` into the install prefix — `npm ci`
   requires its manifest and lock beside the target. Those copies are ignored; edit only the
   canonical ones here.
2. `npm ci` into the prefix, with npm's download cache pointed at `build/node/npm-cache/` so routine
   restoration never rewrites the canonical lock.
3. Verify the staged lock has not drifted from the canonical lock, and fail if it has.

Source and tests use `src/node-modules.ts` to resolve dependencies against the selected graph.

To move dependency versions deliberately: edit `package.json` here, regenerate the lock with npm,
review the lock diff, then run the restore recipe.

### nu

Run `pwsh -NoProfile -File ./brewery/nu/restore-nu.ps1` from the package root.
The script verifies the SHA-256 of each downloaded or cached archive against
[pin.json](nu/pin.json), stages the distribution under `build/nu/`, and checks
the exact version and a Nu pipeline before and after installation. Remove the
cached archive if verification fails. Stop any running package-local Nu processes
before replacing the distribution. Unix platforms require tar.

### mux

On Windows, `pwsh -NoProfile -File ./brewery/mux/restore-mux.ps1` installs the
`tmux.exe` entry point from [psmux v3.3.7](https://github.com/psmux/psmux/releases/tag/v3.3.7).
The [pin](mux/pin.json) records the tagged commit and the SHA-256 digests from the
[upstream release assets](https://api.github.com/repos/psmux/psmux/releases/tags/v3.3.7).
The recipe verifies the ZIP under `build/mux/` before extraction and checks both version
and revision before replacing the executable. If a cached ZIP fails verification, remove
that ZIP and retry. Stop any active psmux sessions before replacing a different binary.
