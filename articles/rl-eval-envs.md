Why LLM-as-Judge is Dead for Science

normal textbook tasks are completely dead. frontier models finish them in 2,000 tokens and never miss.

what actually breaks them (~70% failure rate even after burning 30k–90k reasoning tokens) is when the math and the biology disagree.

for example: a model computes the exact maximum-likelihood tumor purity from noisy sequencing reads, gets a clean number, and ships it. a human computational biologist looks at that same number and immediately throws it out because it implies a negative DNA copy state in a subclone, which is physically impossible.

if you grade that with an LLM-as-judge, the judge gives the model a 10/10 because the reasoning sounds super smart and the code ran without errors.

that's why we ditched rubric grading completely and started building containerized RL environments with pure-python verifiers and shortcut-falsifier scripts. if a greedy heuristic can pass your task, it doesn't go in the bundle.

we just packaged a 5-task teaser bundle (Docker/Harbor format + full reasoning traces + empirical scorecards) and a 200-task uncontaminated lot across liquid biopsy, tumor phylogeny, and clinical stats.


