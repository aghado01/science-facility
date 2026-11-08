    Most "AI agents" in production are a while-loop with tools bolted on.

Give one a task that takes 30 steps instead of 3, and it falls apart — it forgets the goal, floods its own context, and confidently returns something half-done.
LangChain's Deep Agents is a neat answer to that, and the idea is simpler than it sounds: a shallow agent becomes a deep one when you add four things.
1️⃣ A planning tool
The agent writes its own todo list (write_todos) and keeps updating it. Sounds trivial. It isn't — the plan sits in context as a constant reminder of what "done" means, so the model stops drifting halfway through step 12.
2️⃣ A file system
Instead of dragging every intermediate result through the context window, the agent writes to files and reads them back (ls / read / write / edit). Context becomes storage, not a landfill.
3️⃣ Sub-agents
Spawn a research agent, a critique agent — each with a fresh, isolated context. The main agent gets the answer back, not the 40k tokens of mess it took to produce it. Context quarantine, basically.
4️⃣ A genuinely detailed system prompt
The part everyone skips. Deep Agents borrows the Claude Code approach: long, example-heavy instructions about how to plan, when to delegate, how to use the tools. The scaffolding only works if the model is told how to hold it.
The insight I keep coming back to: none of this is a new model capability. It's context engineering. The same LLM goes from "impressive demo" to "actually finishes the job" purely because of how its working memory is structured.
If you're building anything long-horizon — research pipelines, multi-source RAG, document workflows — this pattern is worth stealing even if you never install the library.
