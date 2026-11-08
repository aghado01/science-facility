### What is a seam?

A seam is a temporary, narrow connection between two components that are owned independently. It translates and delegates. It does not decide.

A healthy seam has one input and one output. It makes no business decisions, touches no database, causes no financial side effects, sequences no orchestration, and duplicates none of the old implementation. It does not construct or assemble the internals of the component on the other side. The connector in our incident built the pipeline it should only have called. A seam also has an owner, a removal work item, an expiration, and an exit condition. It is temporary by design.

A seam only translates, so it stays small. An interface or type boundary is usually 5 to 30 lines, a feature-flag delegation 5 to 20, a request and response adapter 20 to 80, and a compatibility adapter 50 to 150. Tests and fixtures often run several times larger than the seam itself, which is normal, so we only count production lines of code.

We use line count as a warning signal. When one fires, our engineers take time to investigate, and the question is simple: does this code merely connect two independently owned components, or has it started making decisions and coordinating their internals? Once it does the latter, it is no longer a seam. It is becoming permanent.

### An ounce of prevention

Here are some thoughts on what we adjusted in our process to help prevent Facehuggers.

### Give the agent something good to be near

The agent copies whatever is nearest, so make the right thing the nearest thing. Our north star has two layers: a reference architecture with the shared standards for how we build anything, and a deliberately small solution architecture that names the components, the boundaries between them, the allowed dependencies, and what each component is not allowed to absorb. It is short enough to fit in an agent’s context, and every agent cites both.

The north star also sets the default for temporary code, and the default is a hard cut. No fallbacks, feature flags, shims, or parallel implementations unless they are registered as seams. That includes rollback flags. Rollback safety is a good reason to keep two paths, but it must come with a deletion condition. Without one, a safety net becomes the architecture. The agent has two options: do it properly, or declare a seam. There is no quiet third option.

### Register every seam

Every seam is tagged in code with a marker like @seam SEAM-014 and registered in a seams.yaml file. Each entry records the seam’s type, its owner, when it opened, and the target work that makes it unnecessary: the requirement or ticket that, once delivered, lets the seam be deleted. It also records exit conditions and a backstop date. No target work, no seam. If the correct boundary isn’t ready yet, a seam is allowed, but it must say what will replace it.

yaml

```
- id: SEAM-014
  type: request-response-adapter
  owner: payments
  opened: 2026-09-02
  target_work: REQ-123
  backstop: 2026-12-01
  size_lines: 62
```

Each entry also records the seam’s size in production lines, once when it opens and again as it changes. A seam that has been open for months but stayed small is a different problem from one that grew past the warning line in a week, and the registry shows both.

Most of our seams come in under 100 production lines, so 100 is the warning line. If a seam grows past it, the owner must justify the seam’s scope and removal plan. Past 300, an architecture review is mandatory. Past 1,000, the code is reclassified as a component or alternate implementation, with its own design and its own removal gates. A seam stops being a seam the moment it makes business decisions, reaches into a database, or causes side effects. When an agent tries to add behavior to a seam, the gate fails, and the only way forward is to change the registry on purpose. That turns the quiet conversion from temporary to permanent into a loud one.

If we ran our incident through this registry, the first large merge would trip it. That merge added more than 3,000 lines to the connector, so the 100-line warning would have fired immediately, and the 1,000-line reclassification would have followed. The registry would have forced an architecture review and a removal date well before the migration finished, and the feature flag would have needed its own entry with a removal condition.

Closed seams move to a separate seams-closed.yaml, and seam IDs are never reused. The split keeps the open file small, which matters because agents read it. The closed file becomes the history and audit trail we learn from. Every closure records why the seam existed and how long it lived, and every Facehugger we catch should leave something behind: a new rule, a golden example, or a sharper registry entry.

### Catch it early

Don’t rely on tests alone. Tests check behavior and reviews check changes, so the gates have to check shape. Speed matters too. An agent can grow a seam a long way in a week, so a weekly review is too slow to be the first line of defense.

A preflight agent checks each change against its own task’s spec. It hunts for the unregistered kind of seam: fallbacks, flags, shims, and parallel paths nobody declared. What it can’t do is see drift across tasks, and in our incident the spec itself sanctioned the seam. Memory across tasks is the registry’s job. Size history, open dates, and backstops are how the system remembers what a single agent can’t.

We are backing the preflight pass with a deterministic scanner that reconciles the tags in code against the registry, counts each seam’s production lines, and derives each seam’s open date from git history, so nobody can backdate one. The agent never reports its own seam’s size.

Every week, the architects spend 30 minutes on the registry. It starts with seams over 100 production lines and seams that have grown since last time, then new proposals, seams that have come due, and seams past their backstop. Seams that stay open without growing get a look too, because a small seam that never closes is quietly becoming architecture. The gates catch shape. People judge each seam: does this retirement trigger still make sense, and has this seam outlived the work meant to remove it? Decisions are recorded in the registry. If the team extends a seam twice, it is escalated. We never extend a seam a third time. Agents prepare the agenda, but only architects decide.