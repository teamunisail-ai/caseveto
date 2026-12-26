# Two exact searches

Let S be the set of candidate functions still consistent with the answers. For input i and observed value v, let G(i,v) be the candidate set that returns v. The implementation stores each set as a bit mask. An answer replaces S with its intersection with G(i,v). A custom answer that no candidate returned yields the empty set.

## Choosing a question

A useful input partitions S into at least two nonempty groups. Let P(i,S) be those groups. If no useful input exists, D(S) = 0. Otherwise,

```text
D(S) = 1 + min over useful i (max over T in P(i,S) of D(T))
```

Every group is strictly smaller than S. Any first question costs one turn and must handle its hardest answer. Choosing the best first question and recursively solving each group therefore attains the optimum by induction on the size of S. Previously answered inputs are constant on S and cannot recur. No probabilities are assumed. Choosing a new, unseen value ends the branch immediately.

The bound applies to automatic questions. Manually selecting extra inputs, revising answers or using Undo can change the total. A leaf may contain many functions that agree on all supplied examples.

With N candidates and R inputs the search uses at most 2^N memo entries and O(R N 2^N) time, apart from serialization and value comparison. The UI previews only the next two levels.

## Explaining a result

Start with a table containing just the full set and an empty witness. For each decision, either ignore it or intersect each reachable set with its support. For every resulting set keep a shortest witness. Read the witness for the final survivor set.

After each step the table contains a shortest way to reach every possible survivor set using that prefix. A longer path to the same set never improves a future result because future intersections depend only on the current set. This establishes minimum cardinality, even when several explanations tie. For zero survivors the witness rules out every candidate. A new implementation could still satisfy all these expectations.

With A answers there are at most A × 2^N transitions. Keeping explicit witness arrays costs up to another factor of N per transition, since every useful intersection removes at least one candidate.

## Reproducing the checks

Run `node --test test/core.test.mjs`. The test suite enumerates all three-row binary tables with four labeled candidates, including repeated rows and indistinguishable candidates. It separately compares the evidence search to every subset of six answers on 250 deterministic multi-output tables.
