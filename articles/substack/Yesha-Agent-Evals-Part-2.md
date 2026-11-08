# Agentic Evals: Statistical Tools for Measuring Agent Performance

### An engineer’s guide to measuring performance of a non-deterministic system. This is part 2 of the Agentic Evals series.

[![Yesha Shah's avatar](https://substackcdn.com/image/fetch/$s_!p0nQ!,w_36,h_36,c_fill,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fae0b7258-d0dd-490b-8e37-57c1cb44c18d_714x714.jpeg)](https://substack.com/@yeshas93)

[Yesha Shah](https://substack.com/@yeshas93)

Sep 29, 2026

22

63

Share

*This is Part 2 in the Agentic Evals series. If you are new to agentic evals, start with [Part 1](https://yeshas93.substack.com/p/agentic-evals-a-software-engineers?r=5ikzgp&utm_campaign=post-expanded-share&utm_medium=post%20viewer) which provides a high-level introduction to the types of evals, the eval harness and getting actionable insights from evals. *

There is more to the measurement of an agent than a single number at the end of evals. LLMs (and agents) are stochastic systems. The same prompt can produce different trajectories and outcomes across runs. An example can fail in one eval run but pass in another. Therefore, simply looking at a score does not provide the full picture. We need to employ statistics to reason about this non-determinism. Popular model leaderboards like [Arena.ai](https://arena.ai/blog/arena-rank) (formerly, LMArena or Chatbot Arena) report confidence intervals alongside rank to express uncertainty in the ratings. This article extends this concept further. It provides statistical tools needed to answer four questions:

1. What is the overall agent performance?
2. Is an agent capable of completing a given task?
3. Is an agent consistently able to complete a given task?
4. Is one eval result better than another?

The goal of this article is to introduce the foundational statistical tools to measure a non-deterministic system like an agent. We scope this article to evals that return a binary PASS/FAIL verdict. The same principles can be adapted to score-based evals, but with caution: A score such as 1–5 may be an [ordinal scale](https://en.wikipedia.org/wiki/Ordinal_data). 4 is better than 3, but the distance from 3→4 is not necessarily equivalent to 1→2. Treating such categories as ordinary numbers with equal widths can create misleading averages.

**Caution:** Statistical tools are valid only under specific assumptions which must be verified before applying a formula. The underlying concepts will apply, but the method may differ based on the eval setup.

## Measuring stochastic systems

LLMs are non-deterministic for multiple reasons:

- **Token sampling:** LLMs randomly sample a token from a probability distribution instead of always choosing the highest probability token.
- **Inference engine implementation:** Floating-point precision, batching and parallelisation can make model execution non-deterministic.

Agentic systems amplify this further because an early difference in a trajectory changes the context for every subsequent step. [Research](https://arxiv.org/pdf/2602.07150v3) on repeated agentic evals has observed meaningful run-to-run variance even with temperature 0.

It is common for an eval pass rate history to look like:

```
Run 1: 84.7%
Run 2: 79.1%
Run 3: 87.9%
Run 4: 82.4%
Run 5: 85.6%
```

Relying on a single run could be misleading in estimating the true performance of the agent. A stochastic system is understandable as an aggregate of multiple samples from a population, but not from a single sample. Hence, agent performance measurement must move from a **single run** to **multiple runs**.

## Measuring agent performance

For a binary verdict eval, the simplest performance metric per run is the **pass rate** (**R)**:

```
Pass rate R = Number of passed examples / Number of evaluated examples
```

When the eval is repeated (**K)** times, the expected performance can be estimated using the **mean pass rate (R̄)**:

```
Mean pass rate R̄ = (R₁ + R₂ + ... + Rₖ) / K
```

Each run is a **sample** here. The mean pass rate gives us a point **estimate** of agent performance. According to statistics, every measurement has a **true value **which is derivable only when we collect infinite samples. In reality, we can never know the true value of a measurement. But we can derive a measure of **how precise **our **estimate** is with reasonable confidence. For example, both of the following agents have the same mean pass rate. Agent A’s 84% mean is estimated more precisely because pass rates of its observed runs vary much less:

```
Agent A: 83.8%, 84.0%, 84.2%, Mean pass rate = 84%
Agent B: 78%,   84%,   90% ,  Mean pass rate = 84%
```

A **confidence interval (CI)** describes how precisely the underlying measure (mean pass rate) has been estimated with a reasonable confidence. In simple terms, a 95% confidence interval gives us a 95% confidence that the interval contains the true value. Statistically, a 95% CI means that if the eval were repeated many times, 95% of intervals built this way would contain the true value.

> The point estimate says where performance appears to be. The confidence interval says how precisely that value has been measured. Both are important to estimate overall agent performance.

[![](https://substackcdn.com/image/fetch/$s_!2mA5!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fb270e1f0-0ebb-4196-8d36-b4046c012826_2880x1280.png)](https://substackcdn.com/image/fetch/$s_!2mA5!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fb270e1f0-0ebb-4196-8d36-b4046c012826_2880x1280.png)

Standard deviation measures variance in the observations. Standard error measures precision.

Confidence interval and the estimate for agent performance can represent one of the following:

- **Benchmark performance:** How is the agent performance on **a frozen evalset**? Popular LLM evals estimate benchmark performance on frozen datasets. This is the most prevalent type of performance measurement used today.
- **Generalised performance:** How is the agent performance over a larger population, beyond the evalset?

The type of measurement available to us and the CI formula used depends on the nature of examples and relationship between them:

- **Independent and random:** The examples are randomly sampled and are independent (the outcome or value of one example does not give any information about the outcome of another). At a large enough value of **(N)**, the mean pass rate has an approximately **normal distribution**. Such a dataset represents the distribution of its super-population. This is a prerequisite for measuring **generalised performance**. A large evalset randomly sampled from a production log can fall in this category.
- **Independent but not random:** The examples are independent, but they were deliberately chosen in a systematic manner. Such evalsets cannot measure generalised performance. Most benchmark datasets fall into this category as the examples are carefully chosen for variety, complexity and quality.
- **Neither random nor independent:** The examples were deliberately selected and some are correlated. This is common in evals for production agents where examples are systematically chosen with some representing different edge cases of the same feature. This is the most likely scenario to occur in practice.

### Normal CI: Generalised performance

*Note: This methodology is inspired from [Miller (2024](https://arxiv.org/html/2411.00640v1)). *

[![](https://substackcdn.com/image/fetch/$s_!4jVI!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F9897b9f0-f625-43f4-a6e3-13a3bca35f79_2880x1220.png)](https://substackcdn.com/image/fetch/$s_!4jVI!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F9897b9f0-f625-43f4-a6e3-13a3bca35f79_2880x1220.png)

The Normal CI can be used when the goal is to estimate generalised performance and the evalset is independent and randomly sampled.

**Randomly sampled** means that examples enter the evalset through a defined random sampling process. For example, if the target population is all production queries received during a month, randomly sampling query IDs from that traffic produces a sample whose composition reflects that population.

**Independent** means that the outcome of one example does not affect or strongly predict the outcome of another. Consider three examples testing a Search feature for an agent. A newly introduced Search bug could cause all three to regress together. These examples are not independent.

These conditions ensure that we can treat the result of each example as a single **statistical observation**. For an evalset containing (**N)** examples with (**K)** runs each, **95% CI** can be computed as:

```
STEP 1: Mean pass rate per example
pᵢ = Number of times example i passed / K

STEP 2: Mean pass rate
p̂ = (p₁ + p₂ + ... + pₙ) / N

STEP 3: Standard Error
SE = (√[Σ(pᵢ − p̂)² / (N − 1)]) / √N

STEP 4: 95% CI
95% CI = p̂ ± 1.96 × SE
```

where:

- **(pᵢ) **is the mean pass rate per example
- **(p̂)** is the observed mean pass rate.
- **(N)** is the number of examples.
- **(K)** is the number of eval runs.
- **(SE)**, or standard error, measures uncertainty in the estimated mean.
- **1.96** is the multiplier used for a two-sided 95% interval under the Normal distribution.

Random sampling and independence do not automatically make this formula applicable. Small evalset size, very few observed successes or failures, intervals that collapse to zero width are signs that the distribution may not be normal. Uncertainty is being under-estimated in this case. If the evalset is small, this is a sign that more (independent) examples are needed. The correct value of (**N)** depends on the specific use-case and needs trial and error.

When (**K)**=1, each example contributes one binary outcome. In this case, a Wilson interval is a better formula for the overall pass rate’s confidence interval.

Randomly sampled and independent examples are rare in practice. Evals are intentionally designed to cover important customer journeys, rare edge cases and specific features.

### Student’s t CI: Benchmark performance

[![](https://substackcdn.com/image/fetch/$s_!y1Y4!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F33253a87-2885-46f1-aa56-259bcfe2b013_2880x1220.png)](https://substackcdn.com/image/fetch/$s_!y1Y4!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F33253a87-2885-46f1-aa56-259bcfe2b013_2880x1220.png)

When examples are deliberately added to the evalset, the composition is no longer representative of the larger population. In this case, we avoid treating individual examples as independent statistical observations and treat the evalset as a single entity.

We run the **complete eval **multiple times where the pass rate of each run becomes a single statistical observation. For (**K)** independent complete eval runs:

```
STEP 1: Pass rate per run
Ri =  Number of examples that passed / Number of total examples

STEP 2: Mean pass rate
R̄ = (R₁ + R₂ + ... + Rₖ) / K

STEP 3: Standard error SE
SD = √[Σ(Rᵢ − R̄)² / (K − 1)]
SE = SD / √K

Step 4: 95% CI
95% CI = R̄ ± t × SE
```

where:

- **(Ri) **is the pass rate from run (**i)**.
- **(R̄)** is the observed mean pass rate.
- **(SD)**, or standard deviation, measures how much pass rates vary between runs.
- **(SE), **or standard error, measures uncertainty in the estimated mean pass rate.
- **(t)** is the multiplier value at 95% confidence with (K-1) degrees of freedom from the [Student’s t-distribution](https://en.wikipedia.org/wiki/Student%27s_t-distribution?#Table_of_selected_values) (two-sided). For example, for **(K)**=3, degrees of freedom is 2. Hence, **(t)**=4.303.

With few runs, the **(t)** multiplier is larger than 1.96 (4.303 at **(K)**=3). This widens the confidence interval. As **(K)** grows, **(t)** approaches 1.96. **3 runs are a practical minimum** to compute a CI using Student’s t.

### Measuring CI for evalsets with correlated examples

If an evalset has correlated examples, the Normal CI formula can no longer treat every example as an independent observation. If examples form well-defined disjoint groups, examples within each feature can stay correlated while the feature groups themselves behave like independent sampling units. In this case, a **cluster-adjusted **version of **Normal CI** can be derived where each cluster becomes an independent statistical observation. This method is described in detail in *[Miller (2024)](https://arxiv.org/html/2411.00640v1). *

```
Search
    Example 1
    Example 2
    Example 3

Inventory
    Example 4
    Example 5
```

Care must be taken for evalsets of complex production agents where clusters can be overlapping:

```
Example 1 → Search + Recommendations
Example 2 → Search + Checkout
Example 3 → Checkout + Payments
```

When the sampling process or dependency structure cannot be modelled credibly, the safer choice of measurement is the benchmark performance using Student’s t CI.

## Measuring performance per example

*pass@k (read: pass at k) was originally proposed in [Chen et al. (2021](https://arxiv.org/html/2107.03374v2)) and pass^k (read: pass hat k) in [Yao et al. (2025)](https://arxiv.org/html/2406.12045v1). [Bjarnason et al. (2026](https://arxiv.org/pdf/2602.07150v3)) demonstrated application to agentic evals. *

At the example level, two measurements are useful:

- **pass@k: **Fraction of examples that passed **at least once** in k runs. This metric measures *capability*. The agent multiple retries to succeed but it is capable of solving the task.
- **pass^k:** Fraction of examples that passed in **all** k runs. This metric measures *consistency*. It is one thing to be able to solve a task once in a while and another to consistently do it. This defines the tasks that the agent is “good at”.

To get a measure of agent stochasticity, the rater should be deterministic or independently validated. [Chen et al. (2021](https://arxiv.org/html/2107.03374v2)) and [Bjarnason et al. (2026](https://arxiv.org/pdf/2602.07150v3)) verify outcomes with unit tests, and [Yao et al. (2025)](https://arxiv.org/html/2406.12045v1) compare the final database state against an expected state. All three use deterministic, programmatic checks. The metric becomes muddled when using LLM judges because the LLM introduces its own stochasticity in providing a verdict.

If an example has (**K)** total observed runs:

```
pass@kᵢ = 1 − C(K − cᵢ, k) / C(K, k)
pass^kᵢ = C(cᵢ, k) / C(K, k)
```

where,

- **(cᵢ)** = Number of successful runs for example i
- **(k)** = Number of attempts being considered. (**k)** less than or equal to **(K)**
- **C(a,b)** is the number of ways to choose **b** items from **a**.

These values are averaged over all examples to derive pass@k and pass^k metrics across the complete benchmark dataset with total **(N)** examples.

```
pass@k = (Σ pass@kᵢ) / N
pass^k = (Σ pass^kᵢ) / N
```

pass@1 equals the mean pass rate for any number of runs **(K)**. Two observations can be made:

- A large (pass@k − pass@1) means retries increase the chance of success.
- A large (pass@1 − pass^k) means success depends heavily on stochastic choices.

## Comparing agent performance across eval runs

[![](https://substackcdn.com/image/fetch/$s_!9w8E!,w_1456,c_limit,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fac7c167c-ebba-4723-a960-cd914ab1c65c_2880x1200.png)](https://substackcdn.com/image/fetch/$s_!9w8E!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fac7c167c-ebba-4723-a960-cd914ab1c65c_2880x1200.png)

A change in an agent increased the eval score from 82% to 84%. Is that an improvement or LLM stochasticity? For metrics that involve a measure of uncertainty in them, it is not sufficient to look at the observed delta (**Δ** = 84% − 82%) between eval pass rates. We need to ask whether the delta is **statistically significant**.

> A **statistically significant** delta is an observed difference that is *unlikely* to have occurred by random chance alone.

We compute a confidence interval to quantify the uncertainty in the delta.

> A delta is statistically significant if its 95% confidence interval does not contain 0. A positive confidence interval implies an improvement and a negative interval implies a regression.

### Normal CI: Generalised performance delta

When examples are randomly sampled and independent, each example can be treated as a statistical observation. This method requires both evals to run on the *same examples*. Each example then acts as its own control, and differences in example difficulty cancel out. Suppose eval A and eval B, each run (**K) **times on the same (**N) **examples.

```
STEP 1: Mean pass rate per example
pAᵢ = Number of passes for example i under Eval A / K
pBᵢ = Number of passes for example i under Eval B / K

STEP 2: Delta per example
dᵢ = pBᵢ − pAᵢ

STEP 3: Mean delta
Δ = (d₁ + d₂ + ... + dₙ) / N

STEP 4: Standard error of the delta SEΔ
SDΔ = √[Σ(dᵢ − Δ)² / (N − 1)]
SEΔ = SDΔ / √N

STEP 5: 95% CI of the delta
95% CI = Δ ± 1.96 × SEΔ
```

where,

- **(Δ)** is the mean performance difference between Eval B and Eval A.
- **(N)** is the number of examples
- **(SDΔ)**, or standard deviation of the delta, measures how much the delta varies across examples.
- **(SEΔ), **or standard error of the delta, measures uncertainty in the estimated mean delta.

The delta **per example** preserves the pairing between the two evals and provides performance delta per example. The **mean delta** **(Δ)** is also mathematically equal to:

```
Δ = Mean pass rate of B − Mean pass rate of A
```

When K = 1, each example produces one pass/fail pair. McNemar’s test is the standard method for this case.

This method can under-estimate uncertainty when only a handful of examples show a difference, a few examples dominate the result, or the estimated uncertainty collapses to zero. If the evalset is small, this is a sign that more examples are needed.

### Welch’s t-test: Benchmark performance delta

For a fixed benchmark, individual examples cannot be treated as independent statistical observations. Instead, treat each **complete eval run** as one observation. Suppose Eval A and Eval B are independently run **(K)** times on the same evalset:

```
Eval A: RA₁, RA₂, ..., RAₖ
Eval B: RB₁, RB₂, ..., RBₖ
```

Welch’s t-test can be used to determine whether the mean delta **(Δ)** is statistically significant. Welch’s t-test does not assume that Eval A and Eval B have the same run-to-run variance. However, it **assumes independence** between observations. This is defensible in practice. On a fixed benchmark, eval runs are generally independent because each run samples fresh LLM outputs. (They are not independent if runs of Eval A and Eval B hit the same outage, rate limit or share cache/seed).

```
STEP 1: Mean pass rate per eval
R̄A = (RA₁ + RA₂ + ... + RAₖ) / K
R̄B = (RB₁ + RB₂ + ... + RBₖ) / K

STEP 2: Mean delta
Δ = R̄B − R̄A

STEP 3: Standard deviation per eval
SDA = √[Σ(RAᵢ − R̄A)² / (K − 1)]
SDB = √[Σ(RBᵢ − R̄B)² / (K − 1)]

STEP 4: Standard error of the delta SEΔ
SEΔ = √[(SDA² / K) + (SDB² / K)]

STEP 5: Degrees of freedom
df = (SDA²/K + SDB²/K)² / [(SDA²/K)²/(K − 1) + (SDB²/K)²/(K − 1)]

STEP 6: 95% CI
95% CI = Δ ± t × SEΔ
```

where:

- **(Δ)** is the mean performance difference between Eval B and Eval A.
- **(K)** is the number of runs per eval. We assume the same number of runs, but this method is applicable even when the number of runs differ between the two.
- **(SDA)** and (**SDB)** measure how much the complete eval pass rates vary between runs for A and B.
- **(SEΔ)**, or standard error of the delta, measures uncertainty in the estimated mean performance difference.
- **(t)** is the multiplier value at 95% confidence with **(dF)** degrees of freedom from the [Student’s t-distribution](https://en.wikipedia.org/wiki/Student%27s_t-distribution?#Table_of_selected_values) (two-sided). For example, if **(dF)**=2, the t-value will be 4.303.

### Inconclusive results and power analysis

An interval containing zero does not establish that the eval configurations perform equally; it may still include important improvements and regressions for specific clusters or sets of examples. **Power analysis** helps estimate how likely an eval setup is to detect a specified effect (mean delta **(Δ)**). Experiment planning using power analysis is outside this article’s scope.

## Quality beyond agent performance

Most traditional evals for LLMs and agents measure **capability**. This section presents other dimensions to measure when evaluating agent quality.

**Agent reliability:** [Rabanser et al. (2026)](https://arxiv.org/abs/2602.16666) propose a statistical framework to measure reliability based on 4 dimensions: consistency, robustness, predictability and safety. Their [leaderboard](https://hal.cs.princeton.edu/reliability/) demonstrates that frontier LLMs from leading AI labs have improved remarkably on capability. But they have improved slower than expected on reliability, (though, latest models show improvements as compared to older models). Agent reliability measurements are non-negotiable when deploying AI agents in mission-critical systems like aircraft, power stations and software-driven cars.

**LLM judge consistency and accuracy**: For evals relying on LLM judge, uncertainty in verdicts is also introduced by the autorater. [Yagubyan (2026)](https://arxiv.org/html/2606.13685v1) and [Haldar and Hockenmaier (2025)](https://aclanthology.org/2025.findings-emnlp.1361/) explore an LLM judge’s ability to agree with itself. They measure autorater self-consistency and differentiate it from accuracy. Autorater measurement and calibration deserves its own treatment and will be covered in a future article.

**Infrastructure reliability: **[Community discussions on Part 1](https://www.linkedin.com/pulse/agentic-evals-software-engineers-guide-part-1-yesha-shah-sdjle/) underscored that agent performance and eval reliability are also dependent on surrounding environmental factors such as tool errors, resource constraints, bad responses, timeouts and LLM quota exhaustion. These should be tracked separately to identify real failures.

## Cost of measuring stochasticity

A single eval run cannot estimate uncertainty in benchmark datasets. **Three runs should be treated as a minimum** when reporting agent performance. However, additional runs add to LLM token consumption. Before reducing the number of runs, it is worth analysing the composition of the dataset. An evalset should contain examples to cover the important customer journeys and nothing more. It is prevalent for evalsets to contain near-duplicates that add no new coverage and consume budget that could have been spent measuring stochasticity. A smaller, high-signal benchmark executed repeatedly can provide more actionable information than a large benchmark executed exactly once. Student’s t can be used with few runs but will produce very uncertain estimates. A wide confidence interval means the current data is not precise enough because of high variability, too few observations, or both.

Normal CI must have large enough number of examples **(N)** to approximate normal distribution.

## Conclusion

Due to LLM stochasticity, agent performance evals must measure uncertainty and report confidence intervals with mean pass rates. When deciding whether a change is an improvement, the performance delta CI must be statistically significant. An interval is inconclusive if it contains 0. Before evaluating a change, it is helpful to define what improvement would justify shipping and evaluate a statistically significant interval against that threshold.

Performance is measured in two forms: Benchmark performance and Generalised performance. Benchmark performance is the most prevalent measurement today. For benchmark performance, multiple eval runs are an operational necessity when measuring uncertainty. There are various methods to compute confidence intervals but the one applicable depends on the nature of the examples within the evalset and its size.

**Note:** Implementations for statistical tools presented here can be found in [SciPy](https://scipy.org/) and [statsmodels](https://www.statsmodels.org/stable/index.html) for Python.

## References

- Arena Team. (2025, December 18). *Arena-Rank: Open sourcing the leaderboard methodology*. Arena. [https://arena.ai/blog/arena-rank](https://arena.ai/blog/arena-rank)
- Bjarnason, B. H., Silva, A., & Monperrus, M. (2026). *On randomness in agentic evals* (arXiv:2602.07150). arXiv. [https://doi.org/10.48550/arXiv.2602.07150](https://doi.org/10.48550/arXiv.2602.07150)
- Chen, M., Tworek, J., Jun, H., Yuan, Q., Pinto, H. P. de O., et al. (2021). *Evaluating large language models trained on code* (arXiv:2107.03374). arXiv. [https://doi.org/10.48550/arXiv.2107.03374](https://doi.org/10.48550/arXiv.2107.03374)
- Haldar, R., & Hockenmaier, J. (2025). Rating roulette: Self-inconsistency in LLM-as-a-judge frameworks. In *Findings of the Association for Computational Linguistics: EMNLP 2025* (pp. 24986–25004). Association for Computational Linguistics. [https://doi.org/10.18653/v1/2025.findings-emnlp.1361](https://doi.org/10.18653/v1/2025.findings-emnlp.1361)
- Keller, A., Kwegyir-Aggrey, K., Steed, R., Rao, A., Sharp, J., & Bergman, A. (2026). *Expanding the AI evaluation toolbox with statistical models* (NIST AI 800-3). National Institute of Standards and Technology. [https://doi.org/10.6028/NIST.AI.800-3](https://doi.org/10.6028/NIST.AI.800-3)
- Miller, E. (2024). *Adding error bars to evals: A statistical approach to language model evaluations* (arXiv:2411.00640). arXiv. [https://doi.org/10.48550/arXiv.2411.00640](https://doi.org/10.48550/arXiv.2411.00640)
- Rabanser, S., Kapoor, S., Kirgis, P., Liu, K., Utpala, S., & Narayanan, A. (2026). *Towards a science of AI agent reliability* (arXiv:2602.16666). arXiv. [https://doi.org/10.48550/arXiv.2602.16666](https://doi.org/10.48550/arXiv.2602.16666)
- Yagubyan, A. (2026). *The coin flip judge? Reliability and bias in LLM-as-a-judge evaluation* (arXiv:2606.13685). arXiv. [https://doi.org/10.48550/arXiv.2606.13685](https://doi.org/10.48550/arXiv.2606.13685)
- Yao, S., Shinn, N., Razavi, P., & Narasimhan, K. (2025). τ-bench: A benchmark for tool-agent-user interaction in real-world domains. In *International Conference on Learning Representations (ICLR 2025)*. [https://proceedings.iclr.cc/paper\_files/paper/2025/hash/1b126cc38b8638e07bef37e7b2bb72bf-Abstract-Conference.html](https://proceedings.iclr.cc/paper_files/paper/2025/hash/1b126cc38b8638e07bef37e7b2bb72bf-Abstract-Conference.html)

*This is Part 2 in the Agentic Evals series. If you are new to agentic evals, start with [Part 1](https://yeshas93.substack.com/p/agentic-evals-a-software-engineers?r=5ikzgp&utm_campaign=post-expanded-share&utm_medium=post%20viewer) which provides a high-level introduction to the types of evals, the eval harness and getting actionable insights from evals.*