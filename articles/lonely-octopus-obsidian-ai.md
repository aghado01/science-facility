# Obsidian and AI: From Second Brain to LLM Wiki

*By Tina Huang | Lonely Octopus*

## Introduction

I learned Obsidian for you. So, here's a CliffNotes version to save you the hours and hours that I have spent building with Obsidian and AI tools. 

You see, Obsidian has been a very popular note-taking tool since it launched in 2020, but it really skyrocketed in popularity in recent years because the way that it's organized and built is just so perfect for AI integrations. You can use it to make an AI second brain, AI databases, and LLM wikis. 

In this guide, we will first speedrun the Obsidian app with all of its major features. Then, we will discuss and demo three levels of AI integrations:
1. **Level 1: AI Second Brain** (You write notes; AI retrieves, analyzes, and answers questions)
2. **Level 2: AI Database** (AI writes notes and logs data into your vault; you read and analyze)
3. **Level 3: LLM Wiki** (A fully AI-managed knowledge base that writes, curates, and maintains itself)

Pay attention, because at the end there will be a little quiz to help you retain all of this information!

A portion of this video is sponsored by GenSpark.

---

## Obsidian Fundamentals & Major Features

Let's start off with the fundamentals of Obsidian as a note-taking app. At its very core, it is all about just a single local folder. If I open that folder in Obsidian, there you have it: this is called an **Obsidian Vault**, which contains all the files and folders inside that local directory. We can open any of those files and immediately view or edit them.

Now, let's speedrun all of the major features of Obsidian. As we go through these, see if you can guess the three major features that make Obsidian so perfect for AI!

### 1. Markdown Files (.md) and Local Storage
Starting off with number one: if you open up one of these files, you can see that it's really easy to read. The format of these files is Markdown (`.md`). It's a very standard, open format that's easy for humans to read, and pretty much any software can open it. 

You can sync your files with third parties if you want, like Dropbox or Google Drive. Obsidian also has its own service called **Obsidian Sync**, which lets you sync up your vault with any existing remote vaults. This is actually one of the only paid features of Obsidian—pretty much everything else is free—and it guarantees end-to-end encryption. In fact, Obsidian is one of the most secure apps out there, to the point where they don't even track how many people have downloaded the app (although their CEO estimates about 5 to 10 million).

### 2. Bidirectional Linking and Graph View
Now let's actually do something. Let's create a new note called *"Stuff about my life"* and type some text:

> *"My name is Tina Huang, and I am an entrepreneur, content creator, and run an AI education company called Lonely Octopus. I used to be a software engineer and data scientist, but for the past 6 years have been doing my own things with an amazing team of people."*

What originally made Obsidian very famous is the ability to link notes using double brackets. You can type `[[Lonely Octopus]]`, click into it, and immediately start another note. If you open the sidebar, you can see all the incoming and outgoing links for the notes you just created. We can write:
- `[[Lonely Octopus]]`: An education company that specializes in teaching ambitious people about AI and tech.
- `[[Data Scientist]]`: People who analyze data and build machine learning models for a living.

This ability to link notes together is what made Obsidian so popular. You can even visualize this: if you press `Cmd + P` (or `Ctrl + P` on Windows), you can open the **Local Graph View**. Here you can see that *"Stuff about my life"* is linked to *"Lonely Octopus"* and *"Data Scientist"*. 

What's really cool is that you can even create **stubs**—links to notes that you haven't actually created yet. The notes that already exist appear in dark gray, while uncreated stubs appear in light gray.

Beyond the local graph, you can open the **Full Graph View** of all the notes across your entire Obsidian vault. You can click the animate button to watch how your knowledge graph evolved over time. You can also filter, search, group nodes, and customize displays. While some users create incredibly aesthetic graph views, even a vanilla version provides a fantastic overview of your thoughts.

### 3. Search Functionality
Obsidian has great built-in search functionality. You can search and filter notes by path, file name, tag, and content. For example, searching for the word *"salmon"* quickly surfaces my food-tracking logs.

### 4. Community Plugins and Themes
Obsidian has a vast ecosystem of community plugins that allow you to integrate with countless third-party tools. There are also lots of custom themes available if you want to customize the look and feel of your vault.

### 5. Rich Embeds
Another very attractive feature of Obsidian is the ability to embed almost anything you want: images (PNGs, JPEGs), PDFs, audio recordings (such as voice notes related to AI video generation), tables, tweets, and code blocks.

### 6. Flexible Metadata and Formatting
Obsidian is very flexible when it comes to formatting and frontmatter metadata. You can add many different types of metadata to your notes and transform them into different views, such as tables, Kanban boards, and dashboards.

### 7. Hotkeys and Command Palette
Obsidian offers extensive hotkeys and keyboard shortcuts. Hitting `Cmd + P` (or `Ctrl + P`) opens up the command palette, allowing you to quickly execute any action and fly through your vault.

---

### A Confession: Why I Use Obsidian
Those are just some of the basics of Obsidian. There is so much more to this app, and I will leave you to explore the rest if you are interested in traditional note-taking. 

However, right now I have a confession to make: **I personally rarely take notes.** 

I am simply not a note-taking person. I only take notes when I am actively learning something, and when I do, I usually just chuck everything into a massive, disorganized Google Doc. Alas! But I know many people who are passionate about meticulously journaling and taking extensive daily notes in Obsidian.

So you might be asking: *Tina, why are you so into Obsidian?* 

The reason I got into Obsidian is because of **how compatible it is with AI**. 

Before we move on, did you catch the three major features that make Obsidian so compatible with AI?
1. **Plain Markdown files (`.md`):** LLMs natively read, write, and parse Markdown without proprietary file formatting issues.
2. **Local file system storage:** Stored locally in regular folders, making it seamless for local scripts, CLI agents, and background tools to access directly.
3. **Interlinking & Metadata:** Rich bidirectional links and metadata allow AI agents to navigate the knowledge graph and understand context.

Now, let's explore the three levels of using Obsidian with AI.

---

## Level 1: AI Second Brain

**Level 1 is just pointing your AI at Obsidian.**

Literally what the name suggests: you have an Obsidian vault that holds your notes and data, you point an AI tool at it, mush them together, and voila—you get what is called an **AI Second Brain**.

### Practical Demo: Querying My Creative Process
In my AI second brain, I have notes covering how I make YouTube videos: my concept generation frameworks, evaluation criteria, and production workflows, all stored as Markdown files.

To access this vault, I gave **Claude Cowork** (Anthropic's local AI agent desktop tool) access to the folder. Then I asked it questions like:
> *"How do I come up with a video concept?"*

Claude queries the vault, reads through the notes, and responds:
> *"Your notes say that you do not have a concept generation problem. The process your notes describe includes coming up with candidate ideas, filtering them by six specific criteria (listed in this note), and then building them out based on the framework in that note."*

You can have full, back-and-forth conversations grounded in your own notes. 

You aren't limited to Claude Cowork either. When I want to build tools based on my notes, I like using coding agents like **Codex** or **Claude Code**. For example, I asked Codex:
> *"Build me a checklist of all these signals to determine if a video concept is worth making or not."*

Codex read through my second brain and generated an interactive checklist titled *"Is this worth filming?"*, allowing me to evaluate video ideas systematically.

### How It Works Under the Hood
In a traditional second brain (popularized by Tiago Forte), the premise is that *your brain is for having ideas, not holding them*. You write down information externally so you can retrieve it later. For example, if Bobby tells you his favorite color is yellow, you note it down. When buying a gift for Bobby later, you search your notes, find that his favorite color is yellow, and purchase the gift.

In an **AI Second Brain**:
- **You** write the notes.
- **AI** retrieves, interprets, and analyzes the information for you.

Because Obsidian is structured as plain Markdown files in a local folder, any AI model can inspect the folder, understand the content, synthesize answers, and extract actionable insights.

### Tooling Options for Level 1
You can use a wide range of AI tools for your second brain:
- **Claude Cowork / Claude Desktop:** Very simple interface, easy setup, and pleasant user experience.
- **Coding Agents (Codex, Claude Code):** Best when you want to programmatically build tools, checklists, dashboards, or apps out of your notes.
- **Open-Source Local Agent Harnesses (Hermes Agent, DeepSeek, OpenCode):** Ideal if you want complete, offline privacy running local open-weights models.
- **Obsidian Community Plugins:** Plugins like **Smart Connections** and **Copilot** integrate conversational AI directly inside your Obsidian interface.

If you are already a diligent note-taker with years of notes across different topics, connecting an AI to your Obsidian vault will let you unlock amazing insights from your own archive.

---

### Sponsor: Taming the Inbox with GenMail (by GenSpark)
While my notes and data in Obsidian make me look organized, my email inbox has historically been another story. I have been low-key terrified of my inbox—at one point having over 17,000 unread emails buried under newsletters and inquiries.

Now I use **GenMail by GenSpark** to handle it. GenMail is an AI email agent that manages your inbox roughly 10 times faster and learns how you write. It sorts messages by priority, placing urgent brand inquiries and invoices right at the top while tucking newsletters away. What used to take an hour of scrolling now takes 5 minutes. 

GenMail also learns your tone from past replies, drafting responses that genuinely sound like you rather than generic templates. You simply review, tweak, and hit send. I also set up automated rules—like auto-forwarding invoice emails directly to my finance folder for tax season. Because it's part of the broader GenSpark ecosystem, you can even convert long email threads into a document or slide outline without leaving the app.

---

## Level 2: AI Database

For Level 1, you write the notes while the AI retrieves and analyzes them. **For Level 2, it's the other way around: AI writes notes into your Obsidian vault, turning it into an AI Database.**

This is especially suitable for people like me who don't enjoy manually writing notes. Both our company documentation system and my personal productivity system are built on this structure.

### Practical Setup: AI Agents Writing to the Vault
In my AI database vault, multiple specialized AI agents continuously log information:
- **Lifebot (Productivity & Health Coach):** I can snap a photo of my unsweetened green tea and message Lifebot: *"Log this for me."* Lifebot calculates the calories (zero), logs the timestamp, and notes it under my OMAD (one meal a day) fasting log.
- **Tacobot (AI Assistant & COO):** I can command Tacobot: *"Create a process doc on how the YouTube topics engine works."* Tacobot drafts the entire standard operating procedure directly into the Obsidian vault.
- **Desktop Widgets & Trackers:** Custom desktop widgets automatically log my Pomodoro deep-work sessions and completed to-do items into daily Markdown logs.

### Why Maintain an AI Database in Obsidian?
1. **Effortless Logging:** You get rich historical logs of your life, habits, and company without manually typing them.
2. **Data-Driven Self-Coaching:** Because your agents have direct access to this repository of structured data, you can ask questions like:
   > *"Lifebot, how do I improve my productivity deep-work sessions based on my personal data?"*
   
   Lifebot inspects the historical logs and provides personalized, actionable recommendations: identifying peak focus hours, sequencing tasks (e.g., scheduling scripting as my hardest cognitive task and leaving operational tasks for later), and optimizing break intervals.
3. **Team Productivity:** Centralizing meeting logs, standard operating procedures, and project notes enables the entire team to stay aligned and work more efficiently.

### Technical Architecture
- **Distributed Agents:** I have AI agents running on my personal computer, my Mac Studio, and a cloud VPS—all writing into the vault.
- **Obsidian Sync:** Using Obsidian Sync, all these machines stay synchronized in real time with end-to-end encryption.
- **AI Models Used:**
  - *Gemini Flash* and *DeepSeek V3/V4* for high-speed, cost-effective processing and formatting.
  - Local *Qwen (e.g. Qwen 2.5 32B)* running on my Mac Studio for total privacy when handling sensitive personal or health data.
- **Wearables:** Health metrics from Apple Health and the Oura Ring feed into the system to correlate recovery with daily output.
- **Human Oversight:** Because everything is stored as plain Markdown files, you can open the vault anytime, read through the notes, edit them, or query them using tools like Hermes.

---

## Level 3: The LLM Wiki

**Level 3 is a fully AI-managed knowledge infrastructure, coined by AI researcher Andrej Karpathy as an "LLM Wiki."**

In Level 3, the AI writes the notes, organizes the structure, retrieves information, and maintains the entire knowledge base. You rarely—if ever—touch the vault yourself.

As Andrej Karpathy describes it:
> **Obsidian is treated as the IDE. The LLM acts as the programmer. The vault itself is the codebase.** You are simply the observer, director, and curator.

### The Concept Behind an LLM Wiki
In Andrej Karpathy's original framework, the LLM Wiki is a pattern for building persistent personal knowledge bases using language models. The core idea is that the LLM incrementally builds and maintains a wiki over time:
- **You** are in charge of sourcing, exploration, and asking the right questions.
- **The LLM** handles all the grunt work: summarizing, cross-referencing, filing, and bookkeeping that makes a knowledge base genuinely useful over time.

In practice, you might keep an LLM agent open on one side of your screen and Obsidian open on the other as the living database.

### Use Cases for an LLM Wiki
This architecture applies across many different domains:
- **Deep Research:** Tracking and synthesizing knowledge on a complex topic over weeks or months (such as my own Hermes LLM wiki).
- **Book Companions:** Reading a complex book, building out chapters, character sheets, recurring themes, and plot threads.
- **Team Knowledge Bases:** Feeding internal wikis with Slack threads, meeting transcripts, design docs, and customer discovery calls.
- **Personal Development:** Tracking long-term goals, psychology, and health experiments.
- **Competitive Analysis & Due Diligence:** Gathering market intel, company profiles, and product comparisons into an organized, queryable repository.

---

### The Three Layers of an LLM Wiki

An LLM Wiki consists of three distinct layers:

1. **Raw Sources (Immutable):**
   This is your curated collection of raw source documents: articles, research papers, transcripts, PDFs, images, and data files. These files are strictly immutable—the LLM reads them as ground truth, but never modifies them.
2. **The Wiki (LLM-Generated & Maintained):**
   A directory of Markdown files completely generated and maintained by the LLM. It includes concept overviews, entity pages, topic comparisons, and synthesized summaries. The LLM creates, updates, and links these pages whenever new source material is introduced.
3. **The Schema (Rules of Engagement):**
   A guideline file (such as `CLAUDE.md` for Claude Code or `AGENTS.md` for Codex/Hermes) that informs the LLM how the wiki is structured, what conventions to follow, and how pages should be indexed.

---

### The Three Core Operations

An LLM Wiki agent continuously performs three primary operations:

1. **Ingesting:**
   When you drop a new source into your collection, you tell the LLM to process it. (In my Hermes setup, I send articles directly to my agent via a Telegram bot). The agent reads the source, synthesizes the core takeaways, creates or updates relevant entity pages, and embeds reciprocal links.
2. **Querying:**
   When you want information from your wiki, you query the LLM. For instance, when I ask: *"How do I build a Kanban dashboard in Hermes?"*, the LLM searches the wiki, synthesizes the documentation and articles I've collected, and returns an actionable step-by-step guide.
3. **Linting (Health Checks):**
   Periodically, the LLM performs a maintenance pass across the vault. It checks for:
   - Contradictions between newer sources and older notes
   - Stale claims superseded by recent developments
   - Orphaned pages lacking inbound links
   - Formatting and metadata issues
   
   Just like code linting or garden pruning, this process keeps the knowledge base clean and consistent as it expands.

---

### Two Special Navigation Files

As your wiki grows to hundreds or thousands of notes, two special files keep everything navigable for both you and the LLM:

1. **`index.md` (Content-Oriented Catalog):**
   A master index of everything in the wiki. Each page is listed by category with a direct wikilink, a one-line summary, and metadata (such as dates and source counts). The LLM updates this catalog automatically upon every source ingest, allowing it to navigate directly to relevant files without scanning the entire vault.
2. **`log.md` (Chronological Audit Trail):**
   An append-only log of every operation that takes place in the wiki: which sources were ingested, what queries were answered, and when linting passes occurred. This provides a transparent timeline of how your knowledge base has evolved and simplifies debugging if an agent makes an unexpected edit.

---

### How to Implement an LLM Wiki
Setting up an LLM Wiki sounds sophisticated, but it can be implemented in minutes:
- **Hermes Agent:** I use a dedicated Hermes profile running an LLM Wiki skill connected to a Telegram bot. Whenever I discover a valuable article or tutorial, I forward it to Telegram, and the agent automatically files and synthesizes it.
- **Claude Code CLI:** Currently the most popular and thoroughly documented method. You can clone an LLM Wiki GitHub repository, configure your `CLAUDE.md`, point Claude Code at an Obsidian folder, and let it manage your notes via terminal commands.
- **Codex / Open Interpreter / OpenCode:** Any capable coding or file-manipulation agent can implement this pattern.

Because Andrej Karpathy intentionally kept the specification general, this workflow is adaptable to almost any AI tool or database—though Obsidian remains the premier IDE for viewing and navigating the resulting Markdown files.

---

## Conclusion & Retention Quiz

Obsidian's true strength is that it doesn't lock your thoughts behind a proprietary cloud database. It gives you total ownership of plain Markdown files in a local folder, making it the perfect playground for AI:
- At **Level 1 (AI Second Brain)**, it supercharges your personal notes with intelligent search and synthesis.
- At **Level 2 (AI Database)**, it automates note-taking by letting agents log your life and work data.
- At **Level 3 (LLM Wiki)**, it becomes an autonomous, self-organizing knowledge base.

### Retention Quiz
Immediately reviewing information is the best way to retain it—and after exploring second brains and memory systems, you definitely don't want this knowledge to go to waste! 

Test your understanding with these quick questions:

1. **What are the three major features that make Obsidian so well-suited for AI integrations?**
2. **How does the flow of information differ between Level 1 (AI Second Brain) and Level 2 (AI Database)?**
3. **In Andrej Karpathy's LLM Wiki mental model, what roles do Obsidian, the LLM, and the vault play?**
4. **What are the three layers (Raw Sources, Wiki, Schema) and the three operations (Ingest, Query, Lint) of an LLM Wiki?**
5. **What roles do `index.md` and `log.md` serve in preventing knowledge entropy as a wiki scales?**

In the end, your brain is the smartest of all. I hope this guide inspires you to explore Obsidian and build your own AI-powered workflows!
