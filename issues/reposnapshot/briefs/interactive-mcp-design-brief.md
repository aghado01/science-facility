# RepoSnapshot interactive MCP design brief

**Status:** Conceptual design draft consolidating the discussion through 2026-10-28.

**Implementation direction:** TypeScript engine with MCP and CLI interfaces.

**Primary use:** Interactive repository exploration and analysis through a growing, queryable session memory.

RepoSnapshot should let an agent acquire repository material into memory, prepare economical representations of that material, and selectively return evidence to its context as an investigation develops. The agent can work with individual files, selected subsystems, complete repositories, or several repositories in one session. Acquisition, enrichment, disclosure, and filesystem export are independently controlled.

The central object is an **in-memory prosthetic working memory**: a retained collection of source observations, prepared representations, stable addresses, structural indexes, and optional relationships. The context window is the temporary working surface onto which selected portions are disclosed. Snapshot files remain useful for preparation, handoff, and tool-free consumption, while the ordinary interactive workflow requires no application-generated filesystem artifacts.

The established requirements below come from the discussion. The architecture, records, operation names, and examples are working proposals that make those requirements concrete. The open decisions identify choices still requiring design or measurement. This brief defines a new direction; existing PowerShell designs remain references for their own implementation and historical rationale.

## Contents

- [Established requirements](#established-requirements)
- [Independent controls and terminology](#independent-controls-and-terminology)
- [Foundations and adaptations](#foundations-and-adaptations)
- [Proposed architecture](#proposed-architecture)
- [Session ownership and repository provenance](#session-ownership-and-repository-provenance)
- [Stable identity and evidence anchors](#stable-identity-and-evidence-anchors)
- [Acquisition and progressive integration](#acquisition-and-progressive-integration)
- [Configured code preparation](#configured-code-preparation)
- [Language analysis and graph enrichment](#language-analysis-and-graph-enrichment)
- [Companion files and native formats](#companion-files-and-native-formats)
- [Virtual payload composition](#virtual-payload-composition)
- [Query and disclosure contracts](#query-and-disclosure-contracts)
- [MCP and CLI operation surface](#mcp-and-cli-operation-surface)
- [Skills and context economy](#skills-and-context-economy)
- [Worked investigation sequences](#worked-investigation-sequences)
- [Retention refresh and optional export](#retention-refresh-and-optional-export)
- [Proposed implementation boundaries](#proposed-implementation-boundaries)
- [Acceptance scenarios and evaluation](#acceptance-scenarios-and-evaluation)
- [Open decisions](#open-decisions)
- [Suggested design sequence](#suggested-design-sequence)
- [Source references](#source-references)

## Established requirements

| ID | Requirement | Consequence |
|---|---|---|
| R01 | Direct tool-result delivery is the primary interactive mode. | The engine can return optimized repository payloads without writing and reopening snapshot files. |
| R02 | The session model grows progressively. | Additional files, repositories, representations, and relationships can be integrated during an investigation. |
| R03 | Previously issued anchors retain their meaning. | Corpus growth, sorting, grouping, and enrichment cannot renumber or reinterpret existing evidence addresses. |
| R04 | Repository provenance is explicit across multiple roots. | Discovery, ingestion, analysis, queries, and export share one session identity registry. |
| R05 | Acquisition and disclosure are independent. | A repository-wide acquisition can return only a small receipt; a small response budget does not narrow the acquisition. |
| R06 | Both staged and combined workflows are supported. | An agent can prepare material for later recall or acquire and disclose selected material in one operation. |
| R07 | Retained material supports repeated query and recall. | Already captured contents can be revisited without rereading their source files. |
| R08 | Progressive disclosure governs context use. | Orientation, search, outlines, relationships, and exact contents are accessible at useful granularities. |
| R09 | The structural summary evolves with the model. | The agent can discover available material, available analysis, and gaps without receiving the entire inventory repeatedly. |
| R10 | Configurable code preparation is fundamental. | Comment stripping and structural regularization of indentation and whitespace remain core ingestion products. |
| R11 | Language-specific analysis can enrich the model tactically. | Structural and semantic capabilities can be applied selectively, without requiring a persistent offline model for every repository. |
| R12 | Companion material remains discoverable and linkable. | Configuration and native serialized formats can have pointers, retained contents, optional structure, and code relationships. |
| R13 | Payload composition is configurable and can remain virtual. | Selected companion material can form structured Markdown or other views without a filesystem document. |
| R14 | The default runtime minimizes filesystem writes, ideally to zero. | Snapshot directories, sidecars, journals, and persistent caches are optional outputs. |
| R15 | Batch preparation and optional disk delivery remain available. | One request can prepare several selections or payloads, including files in a configured temporary directory for later analysis. |
| R16 | Skills provide operational and metacognitive guidance. | Agents receive guidance on economical recall, complementary acquisition, coverage, and appropriate representation choices. |
| R17 | The design serves shared agent infrastructure. | Domain behavior and authoritative skills remain independent of a particular client or host application. |

Stable anchors are primarily a continuity requirement under **growth of the acquired corpus**. Actual source edits, representation changes, eviction, and process restart require their own explicit policies; they must not silently change what a previously returned address denotes.

## Independent controls and terminology

The design has several independent decisions. Keeping them separate prevents implementation convenience from becoming an unwanted workflow restriction.

| Control | Question it answers | Examples |
|---|---|---|
| Discovery and selection | What exists, and what is in scope? | Root, subtree, file types, paths, structural units, related files. |
| Acquisition | What source material enters retained memory? | A few files, all eligible files in a repository, selected companions. |
| Preparation | Which reading representations are created? | Original text, stripped code, regularized whitespace, native companion text. |
| Enrichment | What additional knowledge is derived? | Declarations, imports, references, functional descriptions, code-to-config links. |
| Disclosure | What enters the agent's context now? | Receipt, census, outline, bounded matches, graph neighborhood, selected bodies. |
| Export and persistence | What is written for later use elsewhere? | Portable bundle, Markdown composition, snapshot shards, optional checkpoint. |

**Acquisition** means capturing source material into the model. **Disclosure** means returning retained or derived material to context. **Preparation** produces a reading representation. **Enrichment** adds knowledge about retained material. A **snapshot selection** fixes a collection of source versions and representations; it need not be a file on disk. A **composition recipe** describes how to select and arrange material; a **composition result** identifies the particular material selected on one evaluation.

Useful combinations include:

- Acquire a complete repository, prepare code, return a receipt, and disclose gradually.
- Acquire selected files and immediately return their prepared contents.
- Acquire broadly, enrich one subsystem, and disclose a small relationship neighborhood.
- Query existing memory and disclose an earlier span without any acquisition.
- Capture companion files now and compose their relevant sections later.
- Prepare several bundles, then export only the bundles needed for a separate analysis.

Memory and processing budgets govern acquisition and enrichment. Context budgets govern disclosure. Export has its own container-size and destination policies. These controls may share a request envelope, but their meanings remain distinct.

## Foundations and adaptations

| Foundation | Useful inheritance | Adaptation for the session model |
|---|---|---|
| RepoSnapshot v3 | Discovery and filtering, configurable processors, compact payloads, measured spans, self-description, manifests, and batch generation. | Retain source and prepared content directly; make serialization one delivery path. |
| Earlier RepoSnapshot MCP sketch | Multi-root selections, exact query-to-fetch selectors, guidance, optional handoff, separation of runtime handles from portable artifacts. | Session memory becomes the normal authority during an investigation; exported artifacts are optional. |
| mdnav | Addressed evidence, opening and closing anchors, structural navigation, selective disclosure, and served investigation guidance. | Identity allocation and indexes must tolerate continuing admission and enrichment. |
| Nushell MCP | Retained results, small receipts, explicit retrieval, census before bodies, and guidance disclosed when needed. | Apply these patterns to repository content, source provenance, and domain-specific selectors. |
| RPG-ZeroRepo and CoderMind | Common language-analysis results, structural and functional graphs, partial enrichment, and reconciliation after updates. | Operate over a tactical admitted corpus, retain unresolved observations, and preserve session evidence identities. |

The current v3 CLI reaches serialization before its `PassThru` return, so exposing that switch alone would not provide the intended disk-free engine. Its separation of formatting, measurement, and byte construction is useful implementation precedent. [CLI pipeline](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/rs.core.user.ps1:250), [container functions](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/rs.core.container.psm1:409).

The earlier [MCP surface design](D:/aghado01/science-facility/issues/reposnapshot/design/mcp-surface.md:1) centers an immutable exported artifact with disposable mounted state. The present direction changes the default ownership of investigation state. Portable, self-describing artifacts remain valuable when explicitly produced.

The existing [structural-survey brief](D:/aghado01/science-facility/issues/reposnapshot/briefs/structural-survey-brief.md:1) and [companion crosswalk design](D:/aghado01/science-facility/issues/reposnapshot/design/rs.core.assemble-design.md:491) are forward designs. Their concepts inform this proposal without establishing that general structural navigation or the companion crosswalk already exists in v3.

## Proposed architecture

One domain engine owns the session registry and coordinates source acquisition, preparation, optional enrichment, queries, composition, and export. MCP and CLI adapt requests to that engine. A single authority for identities prevents independently implemented tools from assigning incompatible anchors.

```mermaid
flowchart TD
    A[Repositories and companion files] --> B[Discover and select]
    B --> C[Capture source and prepare representations]
    C --> M[Session registry and retained material]
    M --> E[Optional structural and semantic analysis]
    E --> M
    M --> Q[Query select and compose]
    Q --> D[Bounded disclosure through tool results]
    Q --> X[Optional filesystem export]
    D --> I[Agent investigation]
    I --> B
    I --> Q
```

The registry holds durable-within-session identity and evidence state. Search indexes, parser caches, directory trees, graph projections, and summaries are views or accelerators over that state. A derived index can be rebuilt; evidence promised by an issued handle has a retention obligation.

The initial data model can remain modest: typed records, maps, retained text or byte buffers, and explicit relationships. A graph database, vector store, filesystem-backed database, or persistent indexing service is not a prerequisite. The appropriate data structure follows actual query needs.

A logical record vocabulary could be:

| Record | Principal responsibility |
|---|---|
| Session | Own namespaces, effective policy, operation state, retained material, and model revision. |
| Repository | Identify a checkout or explicit root and its provenance. |
| File | Retain stable identity, path aliases, detected format, assigned role, and discovery metadata. |
| Source version | Identify captured contents, capture basis, coverage, and source observation. |
| Representation | Bind prepared or native content to a source version and effective preparation configuration. |
| Evidence anchor | Address an exact extent within a declared representation. |
| Analysis result | Record capabilities applied, inputs, versions, diagnostics, units, and relationship observations. |
| Relationship | Connect entities or observations with evidence, analysis provenance, and resolution status. |
| Collection or composition | Hold a selection recipe or a particular resolved membership and ordering. |
| Operation and disclosure receipt | Report progress, completion, returned selections, and continuations. |

These are conceptual responsibilities, not a demand for a separate storage subsystem or public tool for every row.

## Session ownership and repository provenance

### Ownership of session memory

The TypeScript runtime owns the live model. Environment variables can supply root defaults, processing profiles, resource limits, or a session identifier. A changing repository model belongs in ordinary process memory; an environment variable can identify that model but does not contain or share it.

A session identifier must resolve to an actual owning process or service. MCP connection lifetime, server-process lifetime, and chat lifetime may differ. The engine therefore needs an explicit session-lifecycle contract rather than assuming that a host always launches one isolated server per chat.

The simplest initial deployment is one owning process with one explicitly scoped investigation session. Supporting several sessions in a shared process requires separate registries and explicit routing. Reconnecting to surviving memory, sharing a session between CLI and MCP, or retaining it after a CLI command exits requires a continuing owner. A future daemon or connection endpoint is one possible mechanism, still to be chosen.

### Root resolution

Both explicit registration and automatic registration during acquisition should be supported. A proposed resolution order is:

1. Honor an explicit repository binding or root supplied with the request.
2. Resolve the most specific existing registration containing the source, when that choice is unambiguous and consistent with known repository boundaries.
3. Otherwise identify the containing Git worktree root when available.
4. For a non-Git tree, use an explicit or configured workspace boundary.

Root discovery should account for nested repositories, submodules, overlapping roots, path aliases, and symlinks. An automatic choice must not silently change an earlier file's repository assignment. If newly discovered root information would change ownership, retain the existing identity and record the relationship or require an explicit reconciliation choice.

The **repository root establishes provenance**. An **investigation scope selects a portion of it**. Exploring two packages in a monorepo ordinarily uses one repository namespace. Two worktrees of the same remote have distinct checkout identities because their contents can differ. Registering a second repository never merges files merely because relative paths or content hashes match.

### Provenance precision

Repository records should carry the resolved root, source kind, available revision information, and relevant capture metadata. Source-version records provide the precise content identity. A Git HEAD value alone does not establish that captured working-tree contents equal that commit.

A sequence of live filesystem reads may observe files at different times. A prepared collection can freeze those observations without claiming that they form an atomic repository-wide revision. A commit-backed capture or another consistent source can support a stronger claim when that mode is implemented.

Discovery metadata such as size and modification time supports selection and freshness checks; it does not substitute for the identity of captured content. Preserve useful facts from their original stage instead of dropping and independently reconstructing them downstream.

## Stable identity and evidence anchors

### Identity layers

The proposed addressing model separates the following:

| Identity | Stable meaning |
|---|---|
| Session identity | The namespace and owner within which short aliases resolve. |
| Repository identity | A particular registered checkout or source root. |
| File identity | A registered file within that repository. |
| Source-version identity | The particular captured content observation. |
| Representation identity | That content under a declared preparation profile and implementation version. |
| Evidence address | An extent or unit in that representation. |
| Derived-view revision | A particular outline, graph interpretation, query result, or composition. |

Short aliases can keep model-facing addresses economical while full provenance remains in the registry. An illustrative address is `R2:F38:V4:U7`: repository `R2`, file `F38`, representation `V4`, and unit or span `U7`. The representation resolves to a particular source version and preparation basis. The syntax and component layout are open. Public addresses must be unambiguous within their stated session scope. Exported addresses need enough namespace information to survive leaving that scope.

### Continuity invariants

1. Admission assigns repository and file identity once. Later discovery cannot renumber those records.
2. Display order is independent of identity. Sorting a file list or changing a grouping changes presentation only.
3. Every content address identifies a declared representation and coordinate basis.
4. A later larger read preserves the coordinates and meaning of an earlier smaller span.
5. New structural units and relationships can surround earlier evidence without replacing its address.
6. Adding unrelated files or repositories cannot change an existing file's content identity or representation identity.
7. Every operation resolves identities through the same registry.
8. An old address either returns its promised evidence or reports an explicit lifetime/retention condition. It never silently returns different content.

For example, `src/parser.ts` might receive `R1:F1`, followed later by `src/index.ts` as `R1:F2`. Alphabetical presentation may put `F2` first. A second checkout's `src/parser.ts` belongs to another repository namespace. Neither addition affects `R1:F1`.

Function names and graph positions are useful navigation labels but insufficient evidence identities. Overloads, nested declarations, duplicate names, and changing grouping can make them ambiguous. Exact spans should be grounded in captured content; structural identities and labels refer to those spans.

If a later analyzer revises a function boundary, the earlier disclosed span continues to denote its original extent. A new structural interpretation can have a new revision and a relationship to the earlier interpretation. Stable evidence does not require pretending that every provisional structural interpretation was permanent.

### Coordinates and transformations

Keep four spaces explicit: source bytes, decoded source text, prepared-representation coordinates, and emitted-payload coordinates. JavaScript string positions, parser offsets, UTF-8 byte offsets, line positions, and rendered-row offsets are not automatically interchangeable.

A practical starting point is a canonical text coordinate convention for addressable representations, with explicit conversion at adapter boundaries. The exact convention remains open. A source map may establish that a prepared span corresponds to one or several original spans; removed or synthesized material needs an honest mapping status. A transformed offset must never be presented as an original-source offset without that mapping.

Changing a profile creates another representation of the same source version and registered file. A content change creates a new source version. The file's current pointer can advance while earlier evidence addresses retain their original basis. A whole-model revision identifies an observation of the evolving indexes; it must not become a dependency that changes every file address after every admission.

Formatting, spacing, prefixes, suffixes, and export codecs operate after evidence identity is established. Their settings can change without changing the underlying evidence address.

## Acquisition and progressive integration

### Acquisition state

The model should distinguish knowledge states rather than treating a registered path as a fully analyzed file. These states are overlapping dimensions: an item can have one prepared view and lack another, or have a structural outline while relationship resolution remains incomplete.

| Dimension | Examples of visible state |
|---|---|
| Discovery | Known path; scope not scanned; excluded by a named policy; inaccessible. |
| Capture | Pointer only; complete captured version; partial captured coverage; capture failed. |
| Preparation | Requested profile available; pending; unsupported operation; preparation failed. |
| Analysis | Outline available; imports extracted; references unresolved; selected analysis pending. |
| Freshness | Captured at a known observation; checked against current source; refresh requested. |
| Disclosure | Never returned; particular extents previously returned; current-context presence unknown. |

An acquisition receipt can summarize admitted files, reused versions, newly prepared representations, failures, pending work, and the selectors through which to inspect the result. A full evolving inventory remains queryable. Small deltas are preferable to repeatedly emitting the complete table of contents.

### Read once and reuse

The ordinary reuse guarantee is **one source acquisition per retained observation, with repeated preparation, analysis, and disclosure over that retained material**. Capturing originals as well as prepared views enables a different profile or a deeper analyzer without another source read. Repeated concurrent requests for the same capture or computation should coalesce where their basis and effective configuration match.

This does not promise that a live file can be checked for every possible change without reading it again. Freshness policies should distinguish recalling a captured version from checking or refreshing the live source. A query against session memory should not silently become a live filesystem search.

Selecting a small disclosure does not imply that the backend can safely parse only that fragment. A language adapter may need the whole captured file to establish lexical or syntactic context. The receipt can report the actual acquisition extent while returning only the selected span. If true partial-file acquisition is supported, its missing intervals and version guards must be explicit; portions from different observations cannot be silently assembled into one purported source version.

### Integration and concurrency

A proposed integration cycle is:

1. Resolve repository and file identity and evaluate acquisition policy.
2. Capture or reuse a guarded source version.
3. Compute or reuse the requested prepared representation and local structural facts.
4. Register stable evidence extents and attach the new facts to their inputs.
5. Reconcile affected indexes and relationships.
6. Publish a coherent model update and return the selected receipt or disclosure.

Long acquisitions can expose completed entries while other files remain pending. Their operation handle reports progress and failures, and queries state the coverage available at the revision they observed. A graph query must not see half an update while being told that it observed a coherent completed analysis. Pending enrichment may be visible as pending rather than blocking all content access.

Cancellation and partial failure need clear receipts: which entries became usable, which were untouched, which failed, and which analyses remain incomplete. A failed parser should not erase a successful capture. An empty prepared view should be distinguishable from a failed read or a deliberately omitted body.

Batch acquisition uses the same identities and integration rules as interactive acquisition. It can accept several selections, deduplicate shared inputs, and return one operation receipt with several collection handles. Corpus size is constrained by acquisition resources, not the size of that receipt.

## Configured code preparation

### A primary ingestion product

The default code path captures source, applies the effective language-aware preparation profile, retains the prepared representation, and exposes it for later query and disclosure. Comment stripping and regularization are fundamental to RepoSnapshot's reading experience. Graph enrichment can operate around those representations without becoming a prerequisite for them.

The current active v3 configuration selects `StripComments`, `Indentation`, and `Whitespace`. This provides concrete precedent for the intended default direction, while exact operation defaults for the TypeScript implementation remain a design choice. [Current profile](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/user-config.json:8).

Keep the configuration model simple:

- Named profiles and named operations describe meaningful reader choices.
- Per-language adapters handle syntax-dependent transformations.
- Implementations own valid operation ordering and dependencies.
- Runtime overrides let the agent adapt preparation to its task.
- Each representation records the resolved operations, options, and implementation versions that produced it.

A profile name alone is insufficient provenance if its definition can change. Cache and representation identity must depend on the effective configuration. Changing a session default affects future requests; it does not mutate earlier prepared views.

Examples include ordinary compact implementation reading, preserving documentation for an API-contract investigation, retaining selected comments, and retrieving original text around a construct whose interpretation depends on material omitted from the compact view. These should be economical runtime choices, not separate ingestion systems.

### Language responsibility and fidelity

Adapters must distinguish comment syntax from strings, templates, regular-expression literals, heredocs, directives, and other language constructs. Significant indentation and line boundaries require language-aware treatment. The agent should be able to discover which operations a language adapter actually supports and how it handles uncertain input.

Prepared code is a reading representation. Selected omissions can remove information relevant to runtime behavior, tooling, documentation, or a later task. Original captured contents therefore remain an important verification path. The design must not assume that a stripped view is executable or semantically interchangeable with the source.

For unsupported or uncertain transformations, expose an explicit capability limitation or conservative fallback. Generic readable text is still useful even when a reliable comment stripper or structural analyzer is unavailable. There should be no universal regex fallback advertised as equivalent to every language-specific implementation.

Preparation and enrichment can use different bases. An outline intended to navigate prepared code must resolve to that prepared representation. Source-level analysis can use retained originals and expose mappings where available. Lightweight companion-reference detection can run on a declared source or prepared view; its basis determines whether references in removed comments are represented.

### Representation and serialization

Retained original and prepared contents should exist independently of their serialized rendering. The current v3 codec replaces line breaks with literal `\n` while leaving existing backslashes intact, so rendered rows alone cannot unambiguously recover every original distinction. A new interactive implementation should operate on retained text and use an explicitly defined codec only where a delivery format requires it. [Current codec](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/rs.core.container.psm1:29).

Continue separating source size, prepared-content span, and emitted-payload size. Exact byte measurements and offsets belong to their declared representation or serializer. Token estimates describe a chosen tokenizer or approximation; they are not interchangeable with byte measurements.

Removed material is retrievable only if a representation or residue channel actually retains it. Declaring an omission does not establish a comment sidecar or reversible reconstruction. Retaining the original source is sufficient for original-text recall without first implementing a universal residue framework.

## Language analysis and graph enrichment

### Independent capabilities

Language support should be described through capabilities, not a single supported-language flag.

| Capability | Product | Typical dependency |
|---|---|---|
| Text decoding and addressing | Captured text and exact extents. | Encoding and file-reader support. |
| Code preparation | Configured compact representation. | Appropriate language-aware transformations. |
| Structural extraction | Declarations, signatures, scopes, imports, containment, source extents. | Syntax-aware extraction at a stated fidelity. |
| Static relationship analysis | Import targets, references, inheritance, candidate or resolved calls. | Binding and module-resolution rules; sometimes project configuration or types. |
| Functional enrichment | Descriptions of responsibilities and conceptual groupings. | Optional model-assisted or other explicitly identified analysis. |
| Investigation annotations | Observations, hypotheses, and supporting evidence references. | Agent or user authorship; separate from extracted source facts. |

An adapter contract should declare its accepted inputs, required project context, output coordinate conventions, available capabilities, analysis implementation/version, and diagnostics. Syntax errors, ambiguity, and missing context are useful results. They do not imply that captured text has become unusable.

Static language semantics and model-generated functional descriptions are different kinds of enrichment. Both may contribute to navigation, but their provenance and claims must remain distinguishable. A generated description of a function's purpose cannot acquire the status of a compiler-resolved relationship merely because both appear in one graph.

### Observations and resolution

Retain observations even when their targets are unresolved. A call site can be observed before its callee is identified. An import declaration can be retained before the imported file is acquired. Configuration may be missing, a name may be dynamic, or the language adapter may lack the necessary resolution capability.

A useful relationship record can include its kind, source entity or span, target or target candidates, evidence addresses, producing analyzer, relevant inputs, resolution status, and coverage. Evidence method should be explicit; a label such as `resolved` is not a calibrated confidence probability.

For example:

1. Acquire and analyze `handler.ts`.
2. Retain an import and a call to `validate`, including the exact call site.
3. Report the unresolved destination and the known reason or missing context.
4. Acquire the relevant target module later.
5. Reconcile the relationship using retained observations from `handler.ts`.
6. Make the new connection queryable without changing the earlier call-site address.

Unresolved observations are therefore part of the investigation frontier. They can guide complementary acquisition or a stronger analysis request. An absent resolved edge is insufficient evidence of an absent relationship.

### Scope and dependency acquisition

All additional source and configuration reads needed by analyzers should pass through the shared acquisition boundary. An adapter can request dependencies, but expansion follows an explicit policy: use retained inputs only, acquire within the registered scope, or allow a declared wider expansion. Required inputs and actual acquired inputs remain visible in provenance.

This includes project settings, manifests, imported modules, type declarations, and other analysis context. A compiler integration that invisibly reads arbitrary additional files would undermine the read-once model and make coverage difficult to explain. It can use an engine-supplied source host or equivalent adapter boundary.

Graph queries must state their relevant coverage. “No callers found” means no callers found in the analyzed material by the available analysis under the stated inputs. It does not establish repository-wide absence when the corpus or capability is incomplete. Distinguish missing acquisition, missing analysis, unresolved binding, and unsupported capability.

Cross-repository links use the same evidence discipline. Similar names or identical bytes do not by themselves establish that one checkout depends on another. Known dependency relationships, configured mappings, or explicit comparative queries can connect their separately identified entities.

### Reconciliation and reusable analyses

Adding files can make earlier observations resolvable. Changing source, configuration, analyzer versions, or resolution inputs can invalidate earlier derived relationships even when a referring file's own contents are unchanged. Track those dependencies sufficiently to identify what needs reanalysis.

A first implementation may rebuild derived relationship projections across the admitted corpus while reusing retained text and local extraction. That can be appropriate for a tactical working set. Selective invalidation and incremental parsing should be added where measured costs justify them. Rebuilding a graph view must preserve the underlying registry and evidence addresses.

For deterministic analysis, the desired correctness property is agreement between incremental integration and a fresh analysis of the same captured inputs, effective configuration, and analyzer versions, after canonicalizing incidental IDs. Model-generated descriptions may not be deterministic; their qualification should focus on recorded inputs, retained outputs, provenance, and declared replacement rather than byte-identical regeneration.

Functional groups such as “request validation” can gain members or be reorganized as knowledge grows. Group membership and descriptions are evolving views over stable evidence. Investigation annotations should similarly separate an agent's hypothesis from the source spans offered in support.

### What RPG-ZeroRepo contributes

At local revision `a4e6966c4ff59d84299bc56d6a47ae1f4f7b2885`, CoderMind provides a parser interface accepting a path and source text, with common code-unit and dependency results. Its `parse_partial_repo` accepts already-loaded file maps, and graph updates reconcile relationships after selected file changes. These are useful patterns for a session engine. [Parser interface](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/lang_parser/base.py:8), [result records](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/lang_parser/models.py:27), [partial enrichment](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg_encoder/semantic_parsing.py:853), [updates](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:812).

Its unresolved imports receive placeholders, while invocation insertion returns without an edge when a destination cannot be resolved. The proposed adaptation retains the call-site observation independently. Its incremental/full-rebuild tests offer a useful validation pattern; stable session identity requires additional guarantees beyond graph parity. [Unresolved relationships](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:2051), [parity test](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/tests/test_dep_graph_incremental.py:284).

The inspected ECMAScript adapter uses regex-based extraction for several units and calls, with Tree-sitter used for syntax validation. Capability declarations must describe the operation actually implemented. [Extraction](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/lang_parser/_ecmascript_parser.py:66), [validation](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/lang_parser/_ecmascript_parser.py:462).

Tree-sitter is a candidate for syntax structure and incremental updates; language-native services can offer deeper binding and type information. The library choice remains open. The TypeScript compiler-API reference currently describes TypeScript 6.0 and earlier and flags a different API for 7.1, so implementation work must pin and validate the selected interface. [Tree-sitter documentation](https://tree-sitter.github.io/tree-sitter/), [TypeScript compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API).

## Companion files and native formats

### Participation in the same model

“Out of band” describes a file's treatment relative to the ordinary code payload. It remains part of the session's identity, provenance, discovery, and relationship model. This includes configuration, dependency manifests, schemas, fixtures, build metadata, and other serialized material when relevant to the selected scope.

Format and role are separate. JSON can be configuration, a schema, a fixture, or generated data. A configuration file can itself be executable TypeScript, Python, or PowerShell. Format detection helps choose a reader; role and policy determine the treatment. Role inference should be inspectable and overridable.

| Treatment | Retained state | Available disclosure |
|---|---|---|
| Pointer only | Identity, location, observed metadata, format/role information, known relationships. | Inventory, provenance, code links, follow-up acquisition selector. |
| Captured native material | Source version and native contents behind the same file identity. | Complete native text or exact source slices. |
| Structured companion | Optional format-specific index attached to captured material. | Keys, sections, subtrees, values, and associated source extents where supported. |
| Composed contextual view | Selected companion material arranged with code and relationship evidence. | Markdown, tables, native excerpts, or another appropriate payload. |

Pointer-only treatment is an economical default candidate, not a restriction on acquisition. A repository-wide request may capture all selected companion contents while disclosing only a receipt. Conversely, a particular investigation can leave companions uncaptured until a relationship makes them relevant.

Discovery should preserve followable records for companions demoted from the ordinary code payload. This differs from intentionally excluded paths outside a scan's scope. The inventory must describe the actual policy and coverage rather than implying that every excluded file was discovered.

### A queryable crosswalk

The earlier companion-document design becomes a queryable relationship view over file and evidence records. It should support:

- Code unit to files it mentions, loads, or is governed by.
- Companion file to relevant code units and exact reference sites.
- Repository or subsystem to companions with known, unresolved, or unknown relationships.

Relationship kinds need specific evidence. An exact path string, filename match, or basename match is a lexical observation. A recognized loader operation can provide stronger consumption evidence. A build configuration can apply to a source scope by tooling convention without appearing in code. Computed paths may yield candidates or remain unresolved.

Keep the relationship basis, source location, analyzer, and resolution state. A list of matching strings should not be presented as proof of effective configuration. Both directions of the crosswalk should derive from the same relationship facts rather than separately calculating potentially divergent answers.

RPG-ZeroRepo supplies partial precedents: accepted non-code files can become text-bearing file nodes, registered languages receive structural parsing, and Go module resolution reads `go.mod`. Its default builder filters also exclude several potentially useful companions, including `pyproject.toml`, `requirements.txt`, `Dockerfile`, and `Makefile`. The inspected implementation does not provide the general companion crosswalk proposed here. [Builder and filtering](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:62), [graph construction](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:399), [Go module context](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:2651).

### Native fidelity and optional structure

Start with native captured text and source slices. Add JSON, YAML, TOML, XML, INI, or other format-specific selectors where concrete use justifies them. A shared file registry does not require every key and scalar to become a graph node.

Parsed values can lose distinctions such as duplicate keys, comments, ordering, formatting, aliases, or unresolved interpolation. Structured access should retain its relationship to the native source and state the interpretation it provides. Literal declared values, inferred code relationships, and computed effective settings are distinct products.

Effective configuration may depend on overlays, includes, environment variables, command-line overrides, or executable logic. Reading a native file does not establish that effective state. A future evaluator would need a separately declared input and execution contract. Ordinary companion discovery and disclosure remain useful without it.

Documentation can participate through native text or a later structural adapter, preserving its own meaningful units. The existing broader RepoSnapshot direction treats documents as a composable axis. This brief keeps that extension available without turning a complete document-ingestion system into a prerequisite for the tactical code workflow.

## Virtual payload composition

### Retention navigation and presentation

The virtualization changes when presentation decisions need to be made. Captured material can support several later arrangements without being reread or stored as several redundant documents.

| Layer | Responsibility |
|---|---|
| Retained material | Preserve captured contents, identities, representations, and provenance. |
| Navigational information | Expose sections, keys, roles, units, relationships, and analysis results. |
| Composed payload | Arrange a selected portion for the current reading task. |

Structured Markdown remains a useful output, especially for combining heterogeneous context into a coherent reading sequence. It need not become the underlying storage format. The same companion can contribute to a build overview, a dependency inventory, and the configuration surrounding a particular code path.

A composition can group material by repository, directory, subsystem, workflow, relationship, or explicit investigation question. It can include native excerpts, prepared code, selected values, linked source anchors, and explanations of the observed relationships. Every inclusion preserves its originating evidence and interpretation.

### Recipes results and disclosure

Three objects should remain distinguishable:

1. **Recipe:** selectors, filters, grouping, ordering, desired representations, and presentation preferences.
2. **Resolved result:** the particular selected inputs and arrangement produced at a stated model revision.
3. **Disclosure:** the portion of that result returned in one response, with its framing and continuation.

A recipe can be reevaluated after more files enter memory. A previously issued result continues to identify its original membership and evidence. Pagination of that result should stay bound to the same selection rather than silently inserting new members between pages.

Underlying file and evidence identities remain independent of composition order. Reordering a Markdown bundle changes the presentation; it does not reassign the source anchors used inside it. If composition sections receive their own addresses, those addresses are scoped to the particular result.

The implementation can resolve membership and references without eagerly rendering every body. It can retain a result handle and outline, then materialize only selected sections when requested. Rendering an entire Markdown document before returning a single key would defeat much of the benefit of virtual composition.

### Configurable preparation

A possible workflow is:

1. Capture selected manifests and configuration files.
2. Inspect their structure and code relationships.
3. Prepare a build-context recipe selecting scripts, dependency declarations, relevant compiler settings, and associated code entrypoints.
4. Resolve it to an addressable result and return its outline.
5. Disclose a section or the full composition as needed.
6. Reevaluate the recipe when a second package or repository becomes relevant.

The whole sequence can remain in memory. Exporting the result as structured Markdown or another payload is an additional operation over the same selected material.

This preserves the intended asymmetry: code uses configured stripping and regularization as a primary ingestion behavior; companion material receives appropriate native retention and optional structure; compositions connect them for a particular investigation.

## Query and disclosure contracts

### The evolving orientation

The session needs a queryable table of contents at several levels: repository census, directory and file distribution, available representations, structural units, companion relationships, and optional semantic groupings. Each view should carry usable selectors and report the coverage behind its counts.

Useful questions include:

- What repositories, languages, file types, and major subtrees are known?
- Which contents are retained, which are only pointers, and which selected scopes remain unscanned?
- Which files have outlines, relationship analysis, or functional descriptions?
- What has become available since a previous model revision?
- What surrounds this evidence span: enclosing unit, neighboring units, imports, callers, companions, or tests?
- What remains unresolved, and what additional material could help?

Shape, outline, and census are purposeful views. Arbitrarily returning the first few lines of every file is not an adequate substitute for structural information. When only a text preview is available, label it as a preview and preserve a selector for the complete evidence.

### Search to read

Search should support paths and retained text initially, then structural and relationship queries where capabilities exist. Functional retrieval can be added when the corresponding enrichment is present. Fuzzy or lexical resemblance should be identified as such rather than described as semantic understanding.

Every result that invites a follow-up read should contain an exact selector usable by that read. The agent should not reconstruct addresses from prose or guess current line numbers. A search result should identify its basis: original text, a prepared profile, a structural index, or a functional description.

Searching retained memory and searching uncaptured live source are different operations. Any query option that acquires missing material must make that expansion explicit. Omitted comments in a compact view may explain a negative search result; source recall or a source-based index can answer a different question.

### Bounded disclosure

A disclosure budget applies to the whole returned response, including frames, metadata, summaries, and continuation information. Batched selections share that budget. Count limits, byte limits, and token estimates should have declared units and semantics.

When the selected disclosure exceeds its budget, useful policies include returning a compact selection plan, returning an explicitly requested page, or retaining a resolved result and returning its handle. The agent can choose whole units or a declared continuation within a large unit. Silent truncation and apparently complete partial functions would undermine analysis.

Completion reporting should distinguish:

- Material selected and returned completely.
- Material intentionally omitted by the requested view.
- Material retained but withheld by the response budget.
- Material available through a continuation.
- Material unavailable, uncaptured, unsupported, or failed.

Budget exhaustion in disclosure does not undo successful acquisition. Likewise, an acquisition resource limit must be reported as an acquisition condition rather than a context-size problem.

A continuation should be bound to its source versions, representation, selection, and ordering. It can identify an explicit resolved result rather than copying a full query into every response. Changes to the live corpus must not make consecutive pages skip or duplicate entries silently.

### Framing and structured results

Opening and closing anchors should bracket source-bearing content. The address used in inventory, search, outline, payload, and later citation should be consistent. The repeated closing address makes the end and attribution visible near the content just read, following the existing [mdnav framing design](D:/aghado01/science-facility/mcp/mdnav/src/formatting.ts:135).

An illustrative payload is:

```text
address | path | representation | extent | content
R1:F17:V2:U4 | src/cache.ts | compact | [declared view extent] |
<selected prepared code>
| R1:F17:V2:U4
```

This is a reading-shape example, not a proposed final wire grammar. Framing controls can cover address spelling, field selection, spacing, closing anchors, and extent display. Sensible defaults should be available without requiring the agent to configure typography on every call.

Machine-readable result metadata should carry handles, selectors, counts, provenance, capability status, coverage, diagnostics, and continuations. The model-facing payload should carry the requested evidence economically. Expensive metadata can remain inspectable behind handles rather than repeating a complete provenance record around every span.

MCP supports text content, structured results, and optional output schemas. The referenced specification also recommends a text serialization of structured results for compatibility. The transport design must therefore be tested in intended clients to understand exactly what enters the model's context and avoid unnecessary duplication of full bodies. A server-side token estimate alone cannot establish the host's actual context cost. [MCP tools specification](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#structured-content).

In-context framing and persisted container layout can share identity and measurement contracts while having different rendering choices. Parser-oriented lengths and export byte offsets need not become mandatory attention-facing fields in every interactive return.

## MCP and CLI operation surface

### Semantic operations

The public surface should expose decisions the agent needs to make. Internal scheduling, cache lookup, identity allocation, index selection, shard packing, and cleanup belong to the backend. The following names describe semantic operations; the final number and naming of MCP tools remain open.

| Operation | Agent decision | Normal result |
|---|---|---|
| Open or orient | Register a root or inspect an existing session scope. | Handle, bounded census, provenance, capabilities. |
| Acquire or prepare | Capture selected material with preparation and optional enrichment choices. | Receipt, collection handles, deltas, pending-operation handle if needed. |
| Inspect | Examine inventory, coverage, outlines, representations, or operation state. | Bounded structured orientation and selectors. |
| Query | Search retained material or explore supported relationships. | Matches or neighborhoods with evidence and coverage. |
| Read or disclose | Return selected retained evidence; optionally acquire explicitly requested gaps. | Framed bodies, completion status, continuation. |
| Enrich | Apply selected additional analysis to admitted material under a dependency policy. | Available facts, unresolved observations, diagnostics, deltas. |
| Compose | Define or resolve a task-specific selection and arrangement. | Recipe or result handle, outline, optional immediate disclosure. |
| Export | Write a chosen collection or composition for later consumption. | Artifact paths, manifest, provenance, integrity information. |
| Session control | Refresh selected inputs, inspect retention, or explicitly release state. | Changed-state and handle-lifetime receipt. |
| Guidance | Retrieve capability explanations and operational recipes. | Small named sections of authoritative skill text. |

Some operations may be modes of one tool. For example, a configurable `read` can combine acquisition and disclosure, while a prepare operation selects receipt-only disclosure. Avoid forcing a preliminary open call when an ordinary read can resolve and register its root reliably.

The session can answer queries without a preliminary persistent index build. Expensive preparation or enrichment should have an inspectable operation lifecycle, including progress, completion, cancellation, and per-item failures.

### Configurable request shape

The following example expresses the separation of controls; it is not a committed schema:

```yaml
session: S1
source:
  repository: R1
  select: [src/**, tests/**, package.json, tsconfig.json]
acquire:
  missing: true
  freshness: retained
prepare:
  code_profile: compact
  companions: native
enrich:
  capabilities: [outline, imports]
  dependency_scope: retained
disclose:
  mode: receipt
```

The same acquisition could choose `outline` or `content` disclosure with a separate response budget. A subsequent recall uses stable selectors from the receipt and does not need source selection or acquisition options. Exact names, default precedence, and profile override rules should be settled together for MCP and CLI.

### CLI and batch use

The CLI should expose the same domain operations and effective configuration as MCP, with convenient forms for one-shot use, batches, and requests routed to an existing session owner. Structured input is useful for several acquisitions or compositions in one request; command flags can cover common cases.

A one-shot command can acquire, query, and disclose in the same process. If it prepares memory for a later command or agent, either that memory's owner must remain alive or the user must explicitly choose an export/checkpoint. Returning an in-memory handle and immediately destroying its owner would not satisfy preparation for later investigation.

Batch input should allow several independently named selections, such as implementation, tests, and build context. Shared inputs can be acquired once while each result has its own selection and disclosure policy. A batch can prepare in memory, return several payloads, or write one or more artifacts to an explicitly configured temporary destination.

Default profile, root, acquisition scope, dependency-expansion policy, companion treatment, and disclosure mode should be discoverable. The receipt should expose effective settings when they affect interpretation, without echoing every default on every call.

## Skills and context economy

### Investigation discipline

The skill should teach the agent to manage context as a scarce resource while using retained memory actively. Economical use is task-dependent: broad acquisition can be efficient when it prepares a reusable corpus, and a whole-file disclosure can be appropriate when relationships inside that file matter.

A recurring workflow is:

1. Orient using the session's current inventory and coverage.
2. Identify the uncertainty the next read should resolve.
3. Request a sufficient disclosure: a signature, relationship, span, enclosing unit, or full file.
4. Expand surrounding context when a narrow view leaves important dependencies unclear.
5. Acquire complementary material when the retained corpus has a genuine gap.
6. Recall earlier evidence by address when reasoning returns to it.

The skill should distinguish recovering previously acquired evidence from rereading live source, and distinguish a missing result from an absence claim. It should explain when compact code is sufficient and when original contents, documentation, configuration, or stronger language analysis are needed.

Economy should be measured by the useful investigation completed, including tool-call overhead and missed-context recovery. A rule that always demands the smallest possible slice could increase calls and hide necessary context. The intended behavior is the smallest **sufficient** disclosure.

### Memory and current context

The server can know what it retains and what it has returned. It ordinarily cannot know what remains in the host's current context after compaction or other host behavior.

Keep these distinct:

- Available in session memory.
- Previously disclosed, with representation and extent information.
- Known present in the current context, only when supplied by a host integration.

Redisclosure is a valid recall operation. A prior-read indicator should help selection, not prevent a needed reread. A disclosure history can be compact metadata rather than a second copy of every emitted body. It is not a measure of the agent's understanding or of repository-wide investigation completeness.

### Guidance backend guarantees and host hooks

The backend enforces stable addresses, coherent state, output bounds, explicit omissions, and reliable continuations. The skill teaches retrieval choices. Host integrations can supply lifecycle signals, such as compaction, and request a compact orientation to surviving memory.

Nudges should be conditional and short. Examples include pointing to an existing collection when a broad acquisition would duplicate retained inputs, showing a narrower selector for an oversized disclosure, or reporting unresolved references made resolvable by recent acquisition. Repeated boilerplate would itself waste context.

Core behavior must work without host-specific hooks. Native context injection and compaction events are client responsibilities; a generic MCP server cannot assume it controls them.

Authoritative guidance should live with the shared implementation, following the repository convention at `D:/aghado01/science-facility/skills/reposnapshot/reposnapshot.md`. Thin client-specific entrypoints can route to it. Served topics can include orientation, preparation, recall, companion exploration, enrichment, refresh, and export.

Skill text belongs to operational guidance, separately from investigated source evidence and coverage counts. Mdnav's [served-skill implementation](D:/aghado01/science-facility/mcp/mdnav/src/skills.ts:1) provides a useful precedent for this distinction.

## Worked investigation sequences

The handles and operation names below are illustrative. Each sequence demonstrates a behavioral contract that should survive later API naming decisions.

### Targeted acquisition and later recall

1. The agent supplies a repository path and requests orientation. It receives `R1`, a file-type census, major subtrees, and coverage.
2. It selects a likely subsystem and acquires three files with the compact profile. The return contains an outline and file selectors.
3. It discloses a function and its immediate dependency, receiving fixed evidence addresses.
4. It investigates another subsystem, extending the same session.
5. It later queries the earlier function by its anchor and receives retained evidence without a source read.

The later admissions can change counts, sorting, and relationships. They do not change the earlier addresses.

### Repository preparation with a small receipt

1. The agent requests all eligible code in `R1`, native retention of selected companions, and receipt-only disclosure.
2. The engine starts acquisition and returns operation `O1`.
3. Completed entries become queryable while the receipt and inventory identify pending work.
4. The agent requests an outline of one acquired package and discloses selected bodies.
5. `O1` completes with counts, failures, and collection `C1`; it does not dump the repository into context.

The disclosure budget constrains the receipt and later reads. Acquisition succeeds or fails according to its separate resource budget.

### Complementary acquisition and graph reconciliation

1. `handler.ts` is captured, prepared as representation `R1:F17:V1`, and analyzed.
2. An import and call site are retained, with an unresolved target and evidence span `A1`.
3. The agent acquires the target module and any explicitly permitted resolution context.
4. The graph adds a resolution assertion grounded in those inputs.
5. A bounded neighborhood query returns the new link and the original `A1`.

The engine reuses the original observation. Query coverage still reflects the admitted and analyzed corpus.

### Companions and a virtual Markdown bundle

1. Discovery registers a manifest and compiler configuration as pointers.
2. The agent follows a code-to-configuration relationship and captures both files natively.
3. It requests selected keys or native sections and their reference sites.
4. A build-context recipe resolves to `B1`, containing those selections and related code entrypoints.
5. The agent receives `B1`'s outline, then discloses one section as Markdown.
6. Further acquisition allows a new result `B2` from the same recipe. `B1` remains bound to its earlier selection.

No filesystem document is required. An optional export can serialize either result.

### A second repository and a source refresh

1. The agent adds `R2`, which contains a relative path also present in `R1`.
2. Both files retain distinct repository-scoped identities and can appear in one comparison composition.
3. A file in `R1` changes on disk. A recall still returns the previously captured version.
4. An explicit refresh captures a new version, updates the current pointer, and identifies affected analysis.
5. Earlier citations continue to identify their prior contents; a current-version query selects the new contents.

This distinguishes corpus expansion, comparison, and source mutation within one session.

### Batch export for a queued investigation

1. A batch prepares implementation, tests, and companion-context selections through the same engine.
2. It returns separate handles and bounded summaries, reusing shared captures.
3. An export request writes the chosen payloads to a configured temporary directory and returns their manifest and provenance.
4. A later investigation reads those artifacts or reopens them where import support exists.

A portable artifact must state whether it contains retained evidence, derived indexes, source pointers, or some combination. A pointer to a live file does not carry its contents into the receiving environment.

## Retention refresh and optional export

### Retained evidence and disposable caches

Memory management should distinguish the identity registry, retained evidence, derived analyses, rendered-result caches, and recomputable accelerators. Dropping a parser cache is different from discarding the only captured contents behind a disclosed anchor.

A proposed default is to preserve admitted evidence for the session and apply explicit resource limits to further acquisition. The engine can offer release, reduced retention, or export policies when needed. Silent disk spill would violate the intended zero-write default, and silent evidence eviction would violate continuity expectations.

Exact retention limits remain open. Any supported expiry or explicit release must preserve enough identity information to report that an address is unavailable rather than reassigning it. The design should make the tradeoff visible before relying on a handle whose evidence will not be retained.

### Refresh and reconciliation

Recall uses the requested retained basis. Refresh checks and potentially captures current source. A refresh may leave content unchanged while updating an observation, or create a new source version and invalidate dependent representations or analyses.

Deletion in the working tree should not erase previously retained evidence automatically. Rename handling needs an explicit policy: a confirmed rename may preserve logical file identity and add a path alias; an ambiguous delete-and-add should preserve provenance without guessing continuity. Cross-version symbol tracking is a separate capability from stable captured-span addressing.

Watchers are optional. They can report possible staleness or trigger a configured refresh policy, but cannot make already disclosed evidence change in place. A minimal implementation can rely on explicit refresh and honest capture metadata.

### Optional artifacts

Exports are products of selected session state. They can contain prepared code, native companions, compositions, manifests, and supported analysis metadata. They should record the source versions, effective profiles, relevant capabilities, and enough integrity information to interpret the exported evidence.

Portable artifacts and local session handles have different lifetimes. Reopening an artifact can allocate new local aliases while retaining its original provenance or an explicit address mapping. Exact portable addressing and import compatibility remain open design work.

Temporary destinations, durable destinations, lifecycle cleanup, and overwrite behavior should be explicit choices or documented defaults of an export request. The normal interactive path should not create snapshot files, sidecars, or persistent caches as an implementation side effect.

An optional session checkpoint may preserve more than a reading payload, including recipes or investigation state. It should not be assumed equivalent to a portable snapshot export. Surviving process termination requires such an explicit mechanism or a continuing session owner.

## Proposed implementation boundaries

A single TypeScript package at `D:/aghado01/science-facility/mcp/reposnapshot/` is a plausible home, with a callable domain engine beneath MCP and CLI adapters. This location and package arrangement remain proposals; writing the brief does not create an implementation commitment.

Useful internal boundaries are:

| Boundary | Owns |
|---|---|
| Discovery and source access | Root resolution, inventory, selection, capture, and explicit freshness checks. |
| Session registry | Identity allocation, source versions, representations, evidence retention, and coherent publication. |
| Preparation adapters | Language-specific reading transformations and their effective configuration. |
| Analysis adapters | Structural extraction, static relationships, optional functional enrichment, and declared context requirements. |
| Query and composition | Selectors, coverage, search, graph views, recipes, and resolved results. |
| Rendering and export | Bounded context payloads, framing, optional container layout, manifests, and filesystem output. |
| Client interfaces and guidance | MCP/CLI argument adaptation, operation lifecycle presentation, and served skills. |

These boundaries can begin as ordinary modules in one package. The important property is ownership of facts and contracts. The source-access layer owns captures; the registry owns identity; adapters report facts against declared inputs; renderers choose what to show. Backend services should carry upstream facts instead of reconstructing them from formatted payloads.

The PowerShell implementation, processor configurations, and fixtures provide reference behavior to preserve deliberately. TypeScript need not reproduce PowerShell-specific runspace orchestration or artifact-first sequencing. A language adapter may use an appropriate parser or native service when its deployment and runtime behavior fit the shared infrastructure.

Preparation and analysis interfaces should allow substantial differences in language capability without forcing them into a single abstraction that claims identical fidelity. Generic text access and compact preparation must remain usable when richer enrichment is unavailable.

The default runtime path must account for writes by dependencies as well as its own serializers. Analyzer caches and diagnostic files should be disabled, redirected only under an explicit output policy, or treated as incompatible with the zero-write mode. Ordinary diagnostics can remain in structured results or runtime streams.

Tests should live with the MCP pillar under the repository's chosen test layout, such as `D:/aghado01/science-facility/mcp/tests/reposnapshot/`, rather than introducing several miniature package trees. The exact packaging and dependency pins should follow the first working capability slice.

## Acceptance scenarios and evaluation

The first implementation should be evaluated through interaction sequences that exercise the memory contract. The following are proposed acceptance scenarios, not reports of implemented or passing tests.

| Scenario | Required observation |
|---|---|
| A01 Append files and reorder the inventory. | Earlier repository, file, representation, and span addresses retain their meaning. |
| A02 Add another repository with matching relative paths. | Identities remain unambiguous and earlier evidence is unchanged. |
| A03 Read a small span, then its full file and enclosing structure. | The earlier span remains valid; new containment information refers to it coherently. |
| A04 Acquire a whole eligible repository with receipt-only disclosure. | Acquisition scope is unaffected by the disclosure budget; the response stays bounded. |
| A05 Recall a retained selection repeatedly. | No source reread occurs unless an explicit freshness/acquisition policy requires one. |
| A06 Prepare another profile over retained source. | The file identity stays fixed, the new representation has its own basis, and old evidence remains retrievable. |
| A07 Add a missing dependency and reconcile. | Retained unresolved observations become resolvable without renumbering their evidence. |
| A08 Change resolution configuration without changing referring source. | Dependent analysis is invalidated or recomputed using the changed inputs. |
| A09 Compare incremental and fresh deterministic analysis. | Canonical facts agree for the same captured inputs, configuration, and analyzer versions. |
| A10 Admit a companion as a pointer, then capture and index it. | The same file identity gains capabilities; pointer-only and captured states remain distinguishable. |
| A11 Extend a composition recipe after more acquisition. | A new result can change membership while previous results and continuations retain their selection. |
| A12 Exceed a disclosure budget, including in a batched read. | The response returns an explicit plan/page/handle, counts framing overhead, and reports withheld material. |
| A13 Refresh modified, deleted, or renamed sources. | Current state and earlier captured evidence remain distinguishable; ambiguity is explicit. |
| A14 Fail or cancel part of a long acquisition or analysis. | Receipts identify completed, pending, failed, and untouched work; usable captures remain queryable. |
| A15 Exercise a normal interactive investigation. | No application-generated filesystem artifacts or dependency cache files appear in zero-write mode. |
| A16 Run MCP and CLI against equivalent requests. | Domain selection, effective preparation, provenance, and completion semantics agree. |
| A17 Inspect actual client context delivery. | The effective payload and metadata cost are measured; duplicate body serialization is detected. |
| A18 Reconnect, release evidence, or terminate a session. | Handle behavior follows the declared lifetime and never silently resolves to unrelated state. |

Language-specific qualification should cover syntax that can break preparation or source mapping: strings resembling comments, templates, multiline constructs, directives, significant indentation, Unicode, line-ending differences, and malformed input. Capability failures should leave useful native evidence available when capture succeeded.

Correctness checks and reader-efficiency evaluation answer different questions. Correctness concerns identity, fidelity, coverage, deterministic reconciliation, continuation, and lifetime. Reader evaluation concerns whether the workflow improves useful investigation under matched budgets.

Useful reader measures include task accuracy, citation accuracy, unnecessary redisclosure, context consumed, acquisition/analysis latency, tool-call count, and recovery from incomplete views. Compare preparation profiles, framing choices, navigation, and enrichment separately where possible. Compact payloads and repeated anchors are design mechanisms whose effects should be measured, not assumed to guarantee better reasoning.

## Open decisions

| Decision | Working direction | What needs resolution |
|---|---|---|
| Session owner and attachment | One explicit in-memory owner with reusable handles. | Process-per-session versus shared service; CLI attachment and reconnect semantics. |
| Address grammar | Short session aliases backed by full provenance. | Components, coordinate convention, digest role, and exported namespace mapping. |
| Retention policy | Preserve admitted evidence during the session; explicit resource limits. | Limits, release granularity, old-version retention, and expiry receipts. |
| Capture granularity | Whole-file backing capture where lexical context requires it; narrow disclosure. | Whether initial support needs true partial acquisition and its version guards. |
| Live freshness | Recall captured observations by default; explicit refresh. | Metadata checks, content checks, optional watchers, and race handling. |
| Root reconciliation | Explicit roots plus predictable automatic resolution. | Nested repositories, overlapping scopes, symlinks, aliases, and late root discovery. |
| Preparation defaults | Named stripping and regularization profiles with runtime overrides. | Per-language operation sets, documentation/directive treatment, fallback fidelity, and source maps. |
| Initial languages | A small qualified set plus generic text access. | Which languages best demonstrate the user's actual repository workflows and preparation needs. |
| Structural and semantic tooling | Capability-based adapters over retained inputs. | Parser/compiler choices, version pins, dependency acquisition, and fidelity declarations. |
| Companion defaults | Visibility with configurable pointer, native, and structured treatment. | Classification rules, overrides, initial format indexes, and linkage patterns. |
| Functional descriptions | Optional, separately attributed enrichment. | Whether the first release needs model calls, their provider/configuration, refresh policy, and cost controls. |
| Investigation annotations | Optional records linked to evidence. | Whether notes/hypotheses belong in the first slice and their authorship/revision model. |
| Composition | Recipes and pinned results over shared evidence. | Selector language, defaults for grouping, section identity, and result retention. |
| Public tools | A small surface expressing meaningful decisions. | Which semantic operations are separate tools and which are modes or selectors. |
| MCP delivery | Structured metadata and economical evidence framing. | Client compatibility, actual prompt serialization, token accounting, and resource-link use. |
| Export and restart | Explicit portable artifacts and optional checkpoints. | First export format, import compatibility, address preservation, and state outside reading payloads. |
| Host integration | Optional lifecycle-aware orientation and nudges. | Supported client hooks and how they report current-context presence without making it a core dependency. |

These decisions should be settled through concrete interaction traces and a working vertical slice. None requires turning every repository into a permanently maintained offline graph before the interactive workflow can be useful.

## Suggested design sequence

1. **Specify the memory contract.** Define identity, source/version/representation distinctions, coordinate spaces, scope, retention, and session ownership. Exercise append-only growth, overlapping roots, and an actual source refresh in a small trace.
2. **Demonstrate acquisition and recall.** Implement discovery, configurable code preparation, retained originals, stable selectors, bounded disclosure, and repo-wide acquisition with a small receipt. Demonstrate that later recall reuses retained material.
3. **Demonstrate structural enrichment.** Add a qualified language adapter, unresolved observations, complementary acquisition, coherent reconciliation, and queries with explicit coverage.
4. **Demonstrate companion composition.** Retain pointer and native companion records, add one useful structured selector and evidence-based linkage, then prepare and disclose a virtual Markdown bundle.
5. **Demonstrate shared interfaces and optional export.** Exercise equivalent CLI/MCP behavior, long-operation receipts, a batch with several selections, and an explicit filesystem handoff.
6. **Qualify and expand.** Measure actual client context delivery and investigation outcomes, then extend languages, deeper analysis, retention options, and host integrations according to observed need.

The decisive demonstration is a complete investigation that acquires material, returns to it later, adds complementary evidence, and preserves every previously issued address throughout. The ability to prepare broadly and disclose selectively must be visible in that demonstration, alongside the compact code representation.

## Source references

The conversation establishes the requirements. The local sources below ground the inherited mechanisms and the boundaries between current implementation and forward design. RPG-ZeroRepo observations refer to revision `a4e6966c4ff59d84299bc56d6a47ae1f4f7b2885`; the analysis here is source inspection rather than runtime qualification of its analyzers.

| Source | Relevance |
|---|---|
| [RepoSnapshot developer orientation](D:/aghado01/science-facility/utils/reposnapshot/AGENTS.md:1) | Reader-oriented payload design, asymmetric code/config/document treatment, carried facts, and byte-layer distinctions. |
| [Earlier MCP surface](D:/aghado01/science-facility/issues/reposnapshot/design/mcp-surface.md:1) | Existing artifact/mount lifecycle, multi-root work, exact fetch selectors, and guidance. |
| [Companion and structural designs](D:/aghado01/science-facility/issues/reposnapshot/design/rs.core.assemble-design.md:491) | Pointer visibility, linkage evidence, inverse crosswalk, and forward structural work. |
| [Structural-survey brief](D:/aghado01/science-facility/issues/reposnapshot/briefs/structural-survey-brief.md:1) | Structure as an orientation product and declared extraction fidelity. |
| [Active preparation configuration](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/user-config.json:8) | Current selection of stripping, indentation, and whitespace processing. |
| [Preparation sequencer](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/processors/default_sequencer.json:1) | Existing language and processor routing to examine during adaptation. |
| [Container implementation](D:/aghado01/science-facility/utils/reposnapshot/reposnapshot-v3/rs.core.container.psm1:29) | Current rendering codec and separate formatting, measurement, and byte construction. |
| [mdnav framing](D:/aghado01/science-facility/mcp/mdnav/src/formatting.ts:65) | Configurable address framing, source spans, and closing anchors. |
| [mdnav decisions](D:/aghado01/science-facility/issues/mdnav/planning/decisions.md:47) | Distinction between persisted payload format and in-context framing. |
| [mdnav served guidance](D:/aghado01/science-facility/mcp/mdnav/src/skills.ts:1) | Authoritative skill delivery separated from investigated evidence. |
| [Nushell MCP design guidance](D:/aghado01/science-facility/mcp/nushell-mcp/AGENTS.md:105) | Retained results, receipts, census, and bounded retrieval. |
| [CoderMind parser records](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/lang_parser/models.py:27) | Common language-unit and dependency contracts. |
| [CoderMind graph reconciliation](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg/dep_graph.py:710) | Rebuilding relationship projections across retained graph inputs. |
| [CoderMind partial enrichment](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/scripts/rpg_encoder/semantic_parsing.py:853) | Enrichment over an already-loaded subset. |
| [CoderMind incremental parity test](D:/aghado01/packages/RPG-ZeroRepo/CoderMind/tests/test_dep_graph_incremental.py:284) | A concrete deterministic incremental-versus-rebuild comparison pattern. |

The specification and library links beside the relevant sections identify protocol and candidate-tooling facts. Their presence does not select a dependency version or fix the final API surface.
