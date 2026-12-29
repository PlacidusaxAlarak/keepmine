# When the file changes again

[中文摘要](zh-CN.md#真实文件回放) · [See how a later edit appears](https://placidusaxalarak.github.io/keepmine/#nearby) · [Source of the user problem](README.md) · [Check the published numbers](check_field.py)

A small change can be hard to reverse. Three context lines around a closing brace may look exactly like three lines around another brace. A longer patch costs more bytes and may contain private code. When is it worth it?

We used 180 modified text files from public commits to compare that trade-off, then followed the same paths backwards to find 131 real sequences of two changes. These are **file histories**. We do not know which changes came from agents, which ones a user wanted to keep, or whether a textually clean result would pass that project's tests. The scripts never execute the sampled files.

## First, use actual subsequent edits

Let A be an earlier file, B the result of the change to undo and C a later version of that path. Given only a whole-file Git diff from A to B and the text C, KeepMine proposes a result for review. In parallel we run [Git's three-way text merge](https://git-scm.com/docs/git-merge-file) as `git merge-file -q -p C B A`. B is the shared base. A clean Git result gives us a separate byte-level comparison. Git cannot tell us the author's intent.

| Git comparator | KeepMine proposal | Cases | What we could verify |
|---|---|---:|---|
| Clean | All changes proposed | 90 | Identical to Git, byte for byte |
| Clean | Some changes held | 5 | Different, pending review |
| Clean | Entire file held | 1 | Different, pending review |
| Conflict | All changes proposed | 8 | Unscored, all eight carry a nearby-edit warning |
| Conflict | Some changes held | 14 | Unscored |
| Conflict | Entire file held | 13 | Unscored |

**90 of 96 clean comparisons agreed.** The six differences were cases 43, 46, 111, 123, 128 and 131. Repeated or ambiguous text caused the matcher to withhold at least one change in each. All 35 Git conflicts stay outside this agreement calculation. There is no measured recovery rate for arbitrary projects.

Across 131 cases, 117 produced a patch. Each went through [git apply --check](https://git-scm.com/docs/git-apply) and an actual apply in a throwaway worktree. We checked the resulting bytes and the staged entries. These checks confirm that the patch implements the proposal. They cannot establish that the proposal is desirable.

[Individual comparisons](results/chains-final.csv) · [File identities and exclusions](results/chains.json) · [Test code](real-changes.mjs)

### What we learned from the disagreements

1. **A matching gap can be in the wrong place.** In [pnpm case 93](https://github.com/pnpm/pnpm/commit/e312671797c04afda777618aa7f2ad3190d3d4a2) a later insertion interrupted an earlier added region. Another empty gap looked like a completed reversal. The first development build left that overlap intact but reported the wrong state. With a complete base, the matcher now requires a restoration at the recorded span before reporting an individual change as already reversed. Case 93 now proposes three blocks and holds one. [Case 96](https://github.com/pnpm/pnpm/commit/12523ec957023fb392998c42979459cee1c2c5d7) also changes from already reversed to held. [Initial results before the fix](results/chains-initial.csv) and [regression tests](../tests/engine.test.mjs) keep the change visible. The final run reuses this set.
2. **Two edits can be adjacent without sharing a line.** We obtained a separate zero-context diff from B to C. For every selected undo span in C, we checked whether it removed any C-side line introduced by that diff or crossed a gap inside the other change. No such intersection was found. In ten files, the two ranges shared an endpoint. Six of the eight full proposals on Git conflicts were in this group. In cases 35 and 80 the algorithms aligned repeated lines differently. Each still had an edit nearby.
3. **Show the risk at review time.** The reviewer marks later edits within the three surrounding lines when it has full versions. The warning appeared for 37 selected blocks across 24 files, including nine clean matches, seven partial proposals on Git conflicts and the eight full proposals above. It is a reminder to inspect dependencies. A missing warning gives no guarantee. Both this audit and the warning were designed after seeing the initial discrepancies.

The CSV uses half-open line intervals. `sharedLines` counts intersections, `interiorGaps` counts strictly internal zero-length intervals, `boundaryPairs` counts touching endpoints and `nearby` counts selected blocks flagged by the product's own alignment. Both algorithms may align repeated text differently.

## Now control the answer

For each public change we can also put the file exactly at the recorded result or introduce a known synthetic edit. That gives an expected text or a line that must be protected. The first 120 cases motivated the whole-file option. We then took 60 additional changes on previously unused paths from the same projects. Those paths were selected before checking the extended matcher. The projects and time window are shared.

| Input and later edit | First 120 | Additional 60 | Total |
|---|---:|---:|---:|
| Short IDs, three lines of context, no later edit | 76 exact | 35 exact | 111 exact, 48 partial, 21 held |
| Full IDs, three lines of context, no later edit | 120 exact | 60 exact | 180 exact |
| Full IDs, three lines of context, unique line prepended | 76 exact | 35 exact | 111 exact, 48 partial, 21 held |
| Full IDs, whole file, unique line prepended | 120 exact | 60 exact | 180 exact |
| Full IDs, three lines of context, replace a changed line | 118 protected | 59 protected | 91 with other changes proposed, 86 held |
| Full IDs, whole file, replace a changed line | 118 protected | 59 protected | 109 with other changes proposed, 68 held |

The prepended line is absent from both recorded versions. Every proposed reversal must land at the original location plus one and the line must survive. For replacement, overwrite the first line of the first change that has result lines. Three deletion-only cases have no such line. The marker must survive exactly once and no selected reversal may remove its line. In this condition we score protection only. An available proposal on another block is counted separately. Across six conditions, 878 nonempty patches were checked and applied in scratch copies.

[First 120 under 1.4.0](results/field-v1.4.csv) · [First 120 under 1.5.0](results/field-checks.csv) · [Additional 60](results/holdout-checks.csv) · [Test code](field-test.mjs)

The four original conditions had identical per-case classifications under 1.4.0 and 1.5.0. Whole-file context is the new option. For a trusted, single text path with later changes, [Git's unified context option](https://git-scm.com/docs/git-show) can include both full versions. KeepMine checks [both full Git object IDs](../SECURITY.md#git-evidence) before using the file as a comparison base. The diff can expose the entire file, including unchanged lines. Keep it private.

## Which commits were considered?

- We used the [same 30-day window](README.md) as the user research, here by commit time. We requested the first 60 entries of each selected default branch in GitHub history order. The [700-entry ledger](results/field-history.csv) preserves this order and each disposition. 607 commits had one parent and 1–16 changed paths. Of these, 385 were beyond the per-project quotas.
- In each project we took ten eligible changes. We considered only modified paths with 1–320 added and deleted lines combined, under 550 characters and without ASCII control characters below 32. We selected the first eligible name sorted by Unicode code point. The filename rules are below. We required both text blobs to be at most 256 KiB each, valid UTF-8 and NUL-free. We retrieved raw bytes through the blob API when GitHub's text field differed. We verified the Git object names. Fourteen commits had no eligible path and two pairs were rejected at the blob check. [First selection](results/field-selection.csv) · [Pairs](results/field-pairs.json)
- For the next five per project we continued the same histories. We skipped a commit when its first eligible path was already in the original sample or encountered earlier in this extension. We skipped 15 repeats, nine without an eligible path and two at the blob check. [Second selection](results/holdout-selection.csv) · [Pairs](results/field-holdout.json)
- These 180 distinct commits span 161 distinct project and path pairs and 5,403 changed lines by GitHub's metadata. The selected later commits run from 2026-12-14 19:48:52 through 2026-12-29 08:36:58 UTC. Project quotas, lexicographic order and recent activity all affect the mix.
- To find A, take each sampled commit as the B to C change. From its parent request the first path-specific history entry in the window. Require a strictly earlier timestamp and a single parent. The result blob must equal B, and its parent must contain a distinct text A at the same path, under the same byte limits. There were 43 without earlier history, five without a strictly earlier time and one excluded by parent count. The 131 accepted cases cover 118 project and path pairs and 122 distinct earlier commits. We did not replace any case based on merge results.

<details>
<summary>Filename rules used for the first eligible path</summary>

The extension must match an item below after conversion to lowercase.

~~~text
rs go ts tsx js jsx mjs cjs py c cc cpp h hpp css scss vue md mdx html lua json toml yaml yml txt sh rb
~~~

Exclude matches of this case-insensitive Python regular expression.

~~~text
(?:^|/)(?:vendor|node_modules|third_party|dist|build|generated|out|target|\.git|\.env|secrets?|credentials)(?:[/.]|$)|(?:^|[./_-])(?:lock|generated|gen|min)(?:[._-]|$)|package-lock|snapshots|\.pem|private[-_]key|changelog|security[-_./]
~~~

</details>

## Reproduce

Run from the 1.5.0 checkout. The first command checks all published tables offline, without GitHub credentials or any project source files.

~~~sh
python3 research/check_field.py
~~~

To replay the actual bytes, use Python 3.10+, GitHub CLI with public read access, Git and Node.js 20+. The reference run used Git 2.43.0 and Node.js 24.18.0 on Linux. Keep the cache private and outside the checkout. [The fetcher](fetch_field.py) requests only the 458 distinct public blobs named by the included cases. Availability can change. A missing or different object fails the replay. The scripts use neutral filenames and isolated Git configuration.

~~~sh
cache=$(mktemp -d)
python3 research/fetch_field.py "$cache"
node research/field-test.mjs "$cache" > "$cache/first.csv"
node research/field-test.mjs "$cache" holdout > "$cache/more.csv"
node research/real-changes.mjs "$cache" > "$cache/chains.csv"
diff -u research/results/field-checks.csv "$cache/first.csv"
diff -u research/results/holdout-checks.csv "$cache/more.csv"
diff -u research/results/chains-final.csv "$cache/chains.csv"
~~~

The published files include identifiers, paths, decisions and results. No sampled source code or session transcript is distributed. Reusing the same cases provides regression checks. It cannot replace additional independent cases or feedback from real users.
