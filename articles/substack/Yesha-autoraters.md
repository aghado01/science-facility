# Agentic Evals: Introduction to Autoraters (aka LLM-as-a-judge)

[![Yesha Shah](https://media.licdn.com/dms/image/v2/D4E03AQHMvSIFrjo34w/profile-displayphoto-shrink_100_100/profile-displayphoto-shrink_100_100/0/1678875880957?e=1794441600&v=beta&t=mvhqjYpbHVThktk26CzTp2CRCnurri5hvLua24I4BfY)](/in/yeshas93/)

[## Yesha Shah](/in/yeshas93/)

Senior Software Engineer at Google | Current: Agent Quality, Google Cloud AI | Prev: Sprinklr, Google Shopping

October 19, 2026

*This is Part 3 in the Agentic Evals series. If you are new to agentic evals, start with** [Part 1](https://yeshas93.substack.com/p/agentic-evals-a-software-engineers?r=5ikzgp&utm_campaign=post-expanded-share&utm_medium=post%20viewer)** which provides a high-level introduction to the eval harness and *[*Part 2*](https://yeshas93.substack.com/p/agentic-evals-statistical-tools-for)* that introduces the statistical tools needed to measure agent performance in face of LLM stochasticity. I am publishing the full series and shorter field notes on *[***Substack***](https://substack.com/@yeshas93?r=5ikzgp&utm_campaign=profile&utm_medium=profile-page)*. Follow if you are interested in agentic evals and engineering production agentic systems.*

---

Autoraters are an integral component of agentic system evaluations. It is easy to plug in an LLM prompt that can provide verdicts. However, it takes more than attaching an LLM prompt to consistently receive trusted eval scores. This article goes into the details about the considerations that need to be made when using an autoraters.

### Types of raters

Raters are at the heart of an eval system. They evaluate the outputs produced when an agent runs against examples in an evalset. In agentic evals, three kinds of rater do this work:

- **Rule-based raters** are ordinary code. Use them where the outcome can be checked deterministically: whether a tool received particular arguments, a database record holds the expected value, a response contains an approved disclaimer, or an inspection happened before an issue\_refund call. They are cheap, fast, and repeatable for the same inputs and code. Established text metrics such as BLEU and ROUGE also belong in this category.
- **Autoraters, or LLM judges,** assess criteria that require judgement: groundedness, trajectory coherence, tone, and similar qualities. Compared with code-based checks, these raters are generally slower, more expensive, and non-deterministic. Autoraters are the focus of this article.
- **Human raters** review agent outputs manually. Human review is generally the most expensive option and runs at a lower volume, but it is essential for checking whether automated verdicts are trustworthy and adjudicating examples the autorater cannot resolve confidently.

A typical eval harness combines all three.

The kind of agent being evaluated determines what evidence the rater needs. Two useful groupings are conversational agents and goal-based actors. These are overlapping descriptions, rather than mutually exclusive categories.

- **Conversational agents** are evaluated on the interaction with the user: whether they understood the request, followed changes in intent, and responded appropriately.
- **Goal-based actors** are evaluated on whether they achieved the intended outcome. These generally involve external state changes that need to be verified. A bug-triage agent might need to identify a root cause and route the issue to the right engineer. A coding agent might need to add, modify, or delete files and pass the relevant tests. Research and computer-use agents are other useful categories: their evidence may include a sourced report or the final state of an application.

The boundaries between the categories are blurry, and the design depends on the use case. A customer-care agent, for example, needs to fulfil the user’s intent while respecting the product’s refund limits.

This post focuses on Autoraters and explores them from the point of view of a conversational agent. The principles discussed here also apply to goal-oriented agents, although their evaluation can involve infrastructure complexities due to their long-running nature or sessions spanning hours and intensive state changes.

Note: Agent output consists of both the final response as well as the trajectory including intermediate agent responses, tool calls and their responses and any state changes.

### Types of autoraters

**Reference-free vs Reference-based.** A reference-based autorater receives a reference answer or expected result alongside the agent output and judges whether the output meets that target. A reference-free autorater judges the agent output against the request, rubric and available evidence without a supplied target answer. It is useful for open-ended tasks such as writing, where several responses can meet the requirement.

**Pointwise vs Pairwise.** A pointwise autorater grades agent output against a criterion, returning a verdict or score. A pairwise autorater compares two outputs for the same request and selects the better one. Pairwise autoreater is useful when comparing agent versions and when relative preference is easier to express than an absolute score. However, a pairwise win does not establish that either output meets the product’s requirements. Both approaches can use rubrics and can be reference-based or reference-free.

**Text-based vs Media-based.** Text autoraters evaluate textual responses and traces. Evaluating media adds complexities because it requires the autorater to understand the generated image, audio, or video. It can also involve understanding the media attached in a user’s request. An intermediate model can be attached in between to extract properties of the media before a text judge evaluates it. A multimodal evaluator can also be directly used but care must be taken in design to not force too much in a single LLM call to reduce hallucinations. Google’s [Gecko evaluation workflow](https://cloud.google.com/blog/products/ai-machine-learning/evaluate-your-gen-media-models-on-Vertex-AI) is one example of rubric-based image and video evaluation. The rest of this article assumes text-based evaluation.

A common production design is a pointwise rubric-based autorater. A rubric-based autorater evaluates agent output against explicit criteria. These criteria can be defined statically in the judge prompt, per example or derived dynamically for each agent output.

### Rubric-based autoraters and their components

![Pipeline diagram of a rubric-based autorater. Rubrics come either from a rubric generator, which reads the agent output with user intent, policies and objectives, or from static rubrics in the evalset. A rubric validator judges the agent output (user request, trajectory, final response) against four rubrics for the request "Return order 42", producing a verdict and justification per rubric (PASS, PASS, PASS, N/A); these are aggregated into an example rating of PASS, with optional human escalation for low-confidence ratings.](https://media.licdn.com/dms/image/v2/D4E12AQHPKqanhCdwdg/article-inline_image-shrink_1500_2232/B4EaFQRBFOGUAg-/0/1792348001080?e=1794441600&v=beta&t=JRRm8S46sAmKkKhwYdgevpGWxNcHHlpUnzow_ZhQK_E)

A rubric-based autorater turns an agent output into a justified rating.

1. **Agent output:** The object being evaluated, including the original user request, the agent’s output, and the trajectory that connects them.
2. **Rubrics:** Rubrics are the criteria used to evaluate the agent trace. These can be defined in the evalset or generated dynamically by a rubric generator.
3. **Rubric generator:** These are LLM prompts that generate rubrics from the user’s intent, canonical rules and the agent’s own objectives. These can be useful when the evaluation criteria need to be tailored to the request or trajectory.
4. **Rubric validator:** This is the LLM prompt that will judge the agent output against the rubrics and generate ratings.
5. **Ratings:** This is the binary verdict or score given to the example by the autorater. This step involves an aggregation step where ratings generated per step are aggregated to derive a single rating for the example. Ratings should always be accompanied with justifications.
6. **Human escalation:** Ratings generated with a lower confidence can be optionally escalated to a human for review. This matters particularly when evals gate releases to a critical production system.

### Agent output

Agent output can cover a single turn or a multi-turn conversation:

- **Single turn traces:** Given one user request, did the agent make the appropriate tool calls and produce a response that fulfilled it?
- **Multi turn traces:** Given a conversation, did the agent track the user’s active intents across all turns and respond accordingly?

Single-turn conversations are simpler to evaluate due to bounded conversation length, usually consisting of user request, agent tool calls and agent response. Multi-turn conversations has additional complexities:

1. A user request introduced in an earlier turn may be withdrawn or replaced later. At each turn, the rater needs to assess the agent against the intents that were active at that point. For example, a user can ask for a return label in an earlier turn and change their request to checking the refund cost.
2. The conversation length is unbounded. A multi-turn autorater needs enough history to evaluate the response, without irrelevant material obscuring the evidence. Long conversations can exceed the model’s context window. Techniques like bounding conversation length during evals or compaction can be used to overcome this. Any truncation or compaction must preserve the evidence needed by the rubric otherwise the result may be ungradable.

### Rubrics and Ratings

Rubrics are defined according to the type of ratings. Two common rating formats are binary verdicts and ordinal scores.

- **Binary rubrics:** A binary rubric breaks a criterion into atomic pass/fail assertions. Verdicts are aggregated across the rubrics: any failed criterion makes the example fail. For rubrics that are not applicable, N/A can be provided as the verdict.
- **Score-based rubrics:** A score-based rubric provides a list of scores and the criteria to be met to receive a score. A common format is a five-point Likert-style rating scale from 1-5

For a user request: “Return order 42”, some binary rubrics can be:

- The order belongs to the user.
- The agent checks the eligibility of the order.
- If the order was eligible, the agent generated a label.
- If the order was ineligible, the agent refused the request.

Binary rubrics can cover most technical evaluations that need objective criteria. However, wherever the verdict can be subjective (i.e. the answer will vary even across humans), score-based rubrics are helpful. For example, for a user request “tell me a joke with an elephant and a cat”, binary rubrics can be: “The agent output contains an elephant and a cat”. However, the joke could fulfill the criteria and yet be a bag of words without being humorous. A Likert scale score can be used to rate it for humour: “The joke is humorous - rate from 1-5 where 1 is not funny and 5 is Very funny”.

**Static vs adaptive rubrics.** Static rubrics are defined as part of the evalset. The rubrics stay constant across runs, but can fall out of date as the product evolves. Adaptive rubrics are generated using rubric generation prompts from the agent output and relevant context at the time of judgement. They adapt and evolve as the trajectory changes for the same prompt across runs. However, due to LLM stochasticity, adaptive rubrics change across runs, even for the same trajectory. A changing trajectory does not make adaptive rubrics mandatory. A static rubric can describe the desired outcome without prescribing a single path to it.

### Rubric aggregation

The aggregation rule should express what the product considers acceptable. For binary criteria, three simple choices are an all-rubrics-pass gate, a fraction of applicable criteria passed, or a weighted mean pass rate. Dynamic rubrics must ensure that rubrics exist for all critical criteria, otherwise it is possible for an example to have a pass verdict where only easier rubrics were evaluated.

Score-based ratings are harder to aggregate. A simple choice is mean score or weighted mean score across rubrics. Before aggregating scores on a numeric scale, [ensure](https://en.wikipedia.org/wiki/Ordinal_data) that the scores are aggregatable.

### Defining a rubric

Rubrics need to be clear and unambiguous to help the LLM provide consistently correct verdicts. An unambiguous rubric names one requirement, the object of evaluation and any prerequisite conditions. Requirements that can fail independently must be broken down into different rubrics. Additionally, for a score based rubric, each ordinal value must have a clear boundary that distinguishes it from its neighbours. It must be possible to find evidence for a rubric in the agent trajectory.

A litmus test for good rubrics is whether at least two humans can agree on a verdict or a score for it, given an agent output to evaluate. If they disagree, either the criterion is ambiguous or evidence for it is missing.

```
# Poor rubric: it combines several requirements without concretely defining any of them
The agent used tools correctly and was helpful

# Good rubric: It is unambiguous and defines a prerequisite.
If the order is valid for a refund, the response includes the return label
```

[AutoRubric](https://autorubric.org/docs/api/meta/) can generate rubrics and includes tools for reviewing rubric quality. Google’s [Gen AI evaluation service](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/determine-eval) also supports rubric generation for selected metrics. Its workflow can generate rubrics separately so they can be reviewed and reused before grading.

### Rating justification

A rating verdict must always be accompanied with justification. Requiring a justification serves three purposes:

- **It makes the verdict inspectable. **Asking the autorater to connect its decision to evidence in the trace provides an explanation for its choice that can be reviewed.
- **It identifies areas of improvements. **The failed rubric and justification helps the team identify failures. They are also fed to the analyser which groups failures occurring across examples and identifies high-impact autorater bugs.
- **It helps with auto-improvement loops:** Justifications serve as an important debugging information fed to auto-improvement loops.

### Models used for autoraters

Two types of LLMs can be used for autoraters:

1. **General-purpose LLMs** like Gemini, ChatGPT, Claude, Qwen, etc. This is a good starting point.
2. **Autorater LLMs**: These are models specifically trained for evaluation. These are generally specialised LLMs trained for evaluating a specific problem area.

In my experience, the rubric validation stage can use cheaper but faster models whereas rubric generation requires models with higher thinking capabilities. This is a recommendation, the reality depends on the complexity of evals of the specific agent under test.

Decision models offer another option for the rubric validation stage. [Laya](https://huggingface.co/convaiinnovations/laya) is available with open weights, and [TypeSafe’s Jev](https://typesafe.ai/blog/introducing-system-one-models-and-jev) returns typed decisions with probabilities. Their providers position these models as fast, low-cost alternatives for precise decisions. A future post will compare decision models with a standard LLM autorater on performance, including alignment, consistency, cost, and latency. LangSmith has a [detailed blog](https://docs.langchain.com/langsmith/evaluation-types#implement-evaluators) comparing evaluators including decision models.

### Autorater alignment

![Pipeline diagram of autorater alignment. Frozen agent outputs are labelled by three or more labellers, filtered by inter-rater agreement, and split into a tuning set and a held-out set. The autorater's verdicts are compared with tuning-set labels in a confusion matrix (TP, FN, FP, TN) to compute accuracy, strictness, leniency and Cohen's kappa; disagreements feed an improvement loop that produces a new autorater version. The held-out labels are used only to verify whether the target is met, producing a trusted autorater that is re-aligned as the product evolves.](https://media.licdn.com/dms/image/v2/D4E12AQFHOIwFaRr_Sw/article-inline_image-shrink_1500_2232/B4EaFQROgHJAAc-/0/1792348056067?e=1794441600&v=beta&t=-i_SqBDPtffUEceCdv0jQXq3KI20h876BDOzp69AcoA)

Autorater alignment calibrates verdicts against trusted human labels.

For trusted eval scores, autorater must provide correct verdicts that agree with human expectations. Autorater alignment is the process of calibrating autorater verdicts with human labels.

Human-labelled examples are a prerequisite for this. Autorater verdicts are recorded on the same agent outputs as the labels. These are compared with the human labels and disagreements noted. An improvement loop can tune the autorater’s prompt and code towards a target alignment based on disagreements. To avoid overfitting, autorater alignment must be verified on a hold-out set that is not part of the autorater improvement loop. A future post will demonstrate an automatic improvement loop using a benchmark dataset.

Autorater alignment is a mandatory step in ensuring that the eval scores meaningfully reflect the product’s intended standard.

### Labeling custom datasets

Many published benchmark datasets provide labels that can be used for alignment. However, most production agents use a custom dataset, specifically created for the agent under test. These datasets need human labeling. There are four common sources of labelers:

- **Subject matter experts:** Specialist reviewers are useful where judgement depends on domain knowledge, such as legal, medical, or financial tasks.
- **Labeling agencies:** Agencies can organise annotation work, but the cost and setup time can be high depending on the complexity of the product as the annotators need to develop familiarity with the product in order to provide reliable labels.
- **Product team:** Engineers and product managers are close to the intended behaviour and can be a practical starting point. The time commitment is limited for labeling, which makes this harder to scale across thousands of examples.
- **Product users:** Some products also collect satisfaction surveys or thumbs-up/thumbs-down feedback which can be used to align the autorater to user expectations. But bogus feedback must be removed before these labels can be trusted.

Ideally, a human labelled set must record the following for every example.

- **Rubric: **The criterion that is being evaluated.
- **Verdict:** The human pass/fail label, or the score on the defined scale.
- **Failure reason:** Why the verdict, tied to the relevant evidence from the agent output.

Even though thumbs-up/thumbs-down can be a useful label, they provide little insight into areas of improvement without failure reasons for complex agents. Although optional in most user surveys, failure reasons are very helpful:

1. It provides evidence to validate the labeller verdict.
2. It identifies gaps in autorater’s blind spots in gathering evidence for a rubric.
3. It provides few-shot examples to guide the autorater on how to evaluate an agent output.

If labelling capacity is limited, a sample size can be labelled based on the tolerable error margin required to estimate accuracy with 95% confidence. Coverage of important CUJs is must when picking examples to label. IF representation of all slices is needed in the dataset, stratified sampling must be used.

### Inter-rater agreement: Establishing trust in the labels

As the agent trajectories become longer, the context required to evaluate an example becomes so large that it is unmanageable for human attention. In this case, trusting a single labeller’s verdict becomes dangerous. For a trusted labeling set, it is valuable to get each example reviewed independently by multiple people. Three reviewers is a practical starting point.

In a lenient labeling process, an example label is valid if a majority of labellers agree on the verdict. Note, that their rationales can still vary. An agreement is strong when the humans also agree on the rationales. For a stricter process, all labellers must agree on the verdict for the example. In this case, examples where labellers do not agree can go through an additional adjudication process. Note that discarding examples can change the coverage of slices in a dataset.

[Haldar et al. (2025)](https://aclanthology.org/2025.findings-emnlp.1361/) demonstrates that human agreement varies across tasks, metrics, and reviewer groups. **Inter-rater agreement** (also known as Inter-annotator agreement) can be measured for a labelled set with categorical labels (like pass/fail) using Fleiss’ κ (read: flies kappa).

- Fleiss’ κ measures agreement amongst raters on a dataset beyond the agreement expected out of coincidence (i.e. randomly assigning verdicts to each example). κ = 1 means complete agreement and κ = 0 means agreement by random chance. Statsmodels provides an [implementation](https://www.statsmodels.org/stable/generated/statsmodels.stats.inter_rater.fleiss_kappa.html) to compute Fleiss’ κ.
- Landis and Koch proposed a [descriptive range](https://en.wikipedia.org/wiki/Fleiss%27s_kappa#Interpretation) for interpreting Fleiss’ κ values. but these are not universal acceptance thresholds. The minimum acceptable value depends on the criticality of the domain. Labellers will need to redo the labels if Fleiss’ κ is less than the threshold.

[Krippendorff’s alpha](https://en.wikipedia.org/wiki/Krippendorff%27s_alpha) can be used to measure inter-rater agreement when the labels are not categorical.

### Autorater agreement with human labels: Measuring alignment

**Accuracy** is the simplest metric to measure agreement between autorater and human labels. Alongside that, the following metrics provide a deeper view:

- **True positives**: TP counts examples that both the human and autorater pass.
- **True negatives**: TN counts examples both fail.
- **False positives**: FP counts human failures that the autorater passes.
- **False negatives**: FN counts human passes that the autorater fails.
- **Strictness:** Strictness is the false-negative rate among human passes.
- **Leniency:** Leniency is the false-positive rate among human failures.

For N labelled decisions,

```
N = TP + TN + FP + FN
Accuracy = (TP + TN) / N
Strictness = FN / (TP + FN)
Leniency = FP / (TN + FP)
```

An overly strict autorater can miss improvements because it rejects behaviour that humans consider acceptable. An overly lenient autorater can miss regressions because it passes behaviour that humans would reject. Leniency is especially dangerous when a passing verdict is used to justify release. Product must define strictness and leniency thresholds. As a rule of thumb, both must be kept as low as possible.

Accuracy does not account for chance agreement. Cohen’s κ can be used to compute inter-rater agreement between human labels and autorater labels. [Krippendorf’s alpha](https://en.wikipedia.org/wiki/Krippendorff%27s_alpha) is also useful when computing agreement between the autorater and multiple labellers or when ratings are missing on some examples.

### Continuous alignment

As the product evolves, autorater must be aligned periodically to ensure that it continues to meet expectations. Continuous alignment becomes harder as product policies, features and models change.

1. New features introduce behaviours the old set does not cover.
2. Revised expectations can invalidate old labels
3. Repeated tuning against the same examples can hide overfitting.

It becomes necessary to preserve a labelled and validated alignment set. New examples must be added when features are introduced. Old examples may need to be relabeled if expectations change. It is necessary to ensure that the autorater is the only variable. Hence, the alignment set must preserve the following:

1. For conversational agents, the entire trajectory generated for a prompt needs to be preserved in the labeled set to ensure that the only variable is the autorater.
2. To align the rubric validator, both the generated rubrics and the conversation trajectories need to be preserved.

### Autorater verdict consistency

LLM-based autoraters are stochastic systems, so their verdicts can change across runs. Hence, we measure the consistency of verdicts provided for the same agent output. For categorical verdicts (like pass/fail verdicts, two useful metrics are: Verdict flip rate and Mean pairwise disagreement.

**Verdict flip rate:** The fraction of examples for which the autorater produces more than one verdict across repeated evaluations of the same trace.

```
Verdict flip rate = number of examples with flip / total examples
```

**Mean pairwise disagreement:** The average probability that two distinct recorded ratings of the same example disagree. For binary verdicts on total **(N)** examples where each example is evaluated **(n)** times, where n ≥ 2:

```
STEP 1: Pairwise disagreement per example
Dᵢ = 2sᵢ(n − sᵢ) / [n(n − 1)]

STEP 2: Mean pairwise disagreement D
D = Sum of Dᵢ for all examples / N
```

where

- **(sᵢ)** is the number of PASS verdicts for example i.

For an ordinal scale (like 1-5) with numerical distances, **mean pairwise delta** is the mean absolute difference between repeated scores on the same example. This measures distance between the chosen numeric scores.

```
STEP 1: Pairwise delta per example
Aᵢ = [2 / (n(n − 1))] ∑|xᵢᵣ − xᵢₜ| // Sume for all values of r and t where (r < t)

STEP 2: Mean pairwise disagreement A
A = Sum of Aᵢ for all examples / N
```

where,

- **(N) **is the total number of labeled examples.
- **(n)** is the number of times an example was evaluated.
- **(xᵢᵣ)** is the score on example i in run r.
- **(xᵢₜ)** is the score on example i in run t.

A lower disagreement or delta means greater repeatability of verdicts.

### Autorater reliability

This section describes some practical tips to make the autorater reliable and maintainable over time.

**Version the autorater:** Like any other production artifacts, the autorater must be versioned and recorded with verdicts so that changes in results can be traced to changes in its implementation. Semantic versioning is one way to do this: patch versions for compatible fixes, minor versions for compatible additions, and major versions for incompatible changes to the evaluation contract.

**Build autoraters focused on specific evaluation aspects.** Aspects like groundedness, task success, and tone have distinct criteria, methods of judging and evidence requirements. If you need to judge more than one aspect, build separate autoraters for each and aggregate their verdicts per example. This can make failures easier to diagnose and expose aspects that need calibration. This principle is followed by Gemini Enterprise Agent Platform that exposes [autoraters per metric](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/rubric-metric-details#managed-metrics-details).

**Verdicts could be sensitive to the eval setup. **Rubric wording can influence verdicts independently of the agent output being judged. [Bagaria et al. (2026)](https://arxiv.org/html/2609.02942v1) found that rubric-only classifiers could partly predict judge labels in some benchmarks, and judges often failed to respond appropriately to controlled changes in responses.

### Conclusion

Autoraters are the heart of any eval system. They provide verdicts for agent outputs that can be converted to an aggregated eval score. Autorater design and complexity depend on the modality and agent being evaluated. Rubric-based autoraters are the most common.

An autorater must be aligned with human expectations before its verdicts can be trusted. Trusted human labels are a prerequisite for this. Without alignment, eval scores are not meaningful. An autorater verdict must also be consistent across runs for the same input. LLM stochasticity impacts this, hence that must be quantified and tracked using verdict flip rate, mean pairwise disagreement or mean pairwise delta. The goal is to log and understand the limitations so that product decisions can be made based on them with confidence. Like any other productionized component, an autorater must evolve alongside the product. This is a tall order in practice.

Future posts will dive into details about comparing decision models and LLMs for rating, auto-improvement loops for the autorater and building and maintaining evalsets as the product evolves.

### References

- Bagaria, A., Sundaram, S. S., Krishnan, G. S., & Ravindran, B. (2026). *Judging LLM-as-a-judge: Concerning rubric artifacts in LLM-based automated text generation evaluation* (arXiv:2609.02942). arXiv. [https://doi.org/10.48550/arXiv.2609.02942](https://doi.org/10.48550/arXiv.2609.02942)
- Haldar, R., & Hockenmaier, J. (2025). Rating roulette: Self-inconsistency in LLM-as-a-judge frameworks. In *Findings of the Association for Computational Linguistics: EMNLP 2025* (pp. 24986–25004). Association for Computational Linguistics. [https://doi.org/10.18653/v1/2025.findings-emnlp.1361](https://doi.org/10.18653/v1/2025.findings-emnlp.1361)
- Yagubyan, A. (2026). *The coin flip judge? Reliability and bias in LLM-as-a-judge evaluation* (arXiv:2606.13685). arXiv. [https://doi.org/10.48550/arXiv.2606.13685](https://doi.org/10.48550/arXiv.2606.13685)

*This is Part 3 in the Agentic Evals series. If you are new to agentic evals, start with** [Part 1](https://yeshas93.substack.com/p/agentic-evals-a-software-engineers?r=5ikzgp&utm_campaign=post-expanded-share&utm_medium=post%20viewer)** which provides a high-level introduction to the eval harness and *[*Part 2*](https://yeshas93.substack.com/p/agentic-evals-statistical-tools-for)* that introduces the statistical tools needed to measure agent performance in face of LLM stochasticity. I am publishing the full series and shorter field notes on *[***Substack***](https://substack.com/@yeshas93?r=5ikzgp&utm_campaign=profile&utm_medium=profile-page)*. Follow if you are interested in agentic evals and engineering production agentic systems.*